'use strict'

// stdio 传输的客户端（Node 侧）
//
//  一台引擎 = 一个子进程 = 一条长连接。HTTP/1.1 帧直接走
// child.stdin / child.stdout。零 TCP 端口（100 台引擎 ⇒ 0 个端口）。
//
//  ── 为什么自己实现帧解析，而不用 http.request ─────────────────────────────
// `http.request` 只认 socketPath / host+port，没有「走子进程管道」这个选项。
//     硬套 socketPath 会去连一个不存在的路径（ENOENT），
//       而那个错的提示完全不提「你想干嘛」，排查必然跑偏。
//     ⇒ 协议帧这一层自己写，换来「三平台同一个 API」。
//
// 请求行 + 头 + Content-Length 的字节数 + 空行 + body。
// 响应按 Content-Length 切分；请求方要流式时，响应也可以是
// `Transfer-Encoding: chunked`，按块增量交出，不等整个响应结束。
// 没要流式却收到 chunked ⇒ 响亮失败而不是猜，猜错长度会把下一个响应
//   当成本响应的一部分，症状是「随机的 200 里混着别人的 body」。
//
// 严格串行，管道上一次只有一个请求。这不是保守，是协议决定的：
//     一条 stdin/stdout 上交错的两个 HTTP 响应无法区分（没有请求 id）。
//     「并发写出去然后按顺序猜」是错的。
//   调用方同时来两个请求时，第二个在这里排队，等第一个的响应结束才写进管道。
//   流式响应结束（终止块到达）前，下一个请求同样排队。
//   平台的合成本来就在一把全局锁里，这条队列兜的是锁外的少数请求（探活、手动起停）。
// 超时的那个请求，宿主还在算，它的响应迟早会来。等待者在这里标记已结束并改为丢弃后续字节，
//   不出队：删了，迟到的那份响应会被交给下一个请求，症状是「拿到了别人的音频」。
//   排在后面的请求照样等它结束再写，与走 HTTP 时「客户端断开、宿主照样算完」是同一个语义。
// 真要并发，正确做法是多开一个子进程：端口归零之后这很便宜。

const { PassThrough, Readable } = require('node:stream')

function stdioError(code, message) {
  const e = new Error(message)
  e.code = code
  return e
}

class StdioConnection {
  constructor(child, opts = {}) {
    this.child = child
    this.id = opts.id || '?'
    this._buf = Buffer.alloc(0)
    // 已写进管道、在等响应的（最多一个）。
    this._onWire = null
    // 还没写进管道的。
    this._queue = []
    this._closed = false
    this._closeReason = null
    child.stdout.on('data', (chunk) => this._onData(chunk))
    child.stdout.on('end', () => this._failAll('engine ' + this.id + ' stdout closed'))
    child.stdout.on('error', (e) => this._failAll('engine ' + this.id + ' stdout error: ' + e.message))
    if (child.stdin && typeof child.stdin.on === 'function') {
      // 进程刚退出时往 stdin 写会抛 EPIPE。不接住它，整个后端会被一个未处理的 error 事件带走。
      child.stdin.on('error', (e) => this._failAll('engine ' + this.id + ' stdin error: ' + e.message))
    }
    child.on('exit', (code, signal) => {
      this._closeReason = 'engine ' + this.id + ' exited (code=' + code + ' signal=' + signal + ')'
      this._failAll(this._closeReason)
    })
  }

  get closed() { return this._closed }
  get closeReason() { return this._closeReason }

  _failAll(reason) {
    if (!this._closed) {
      this._closed = true
      if (!this._closeReason) this._closeReason = reason
    }
    const pending = (this._onWire ? [this._onWire] : []).concat(this._queue.splice(0))
    this._onWire = null
    for (const w of pending) {
      if (w.resp && w.resp.stream && !w.resp.stream.destroyed) {
        w.resp.stream.destroy(stdioError('ENGINE_STDIO_CLOSED', reason))
      }
      if (!w.settled) w.settleReject(stdioError('ENGINE_STDIO_CLOSED', reason))
    }
  }

  _onData(chunk) {
    this._buf = this._buf.length ? Buffer.concat([this._buf, chunk]) : chunk
    for (;;) {
      let progressed
      try {
        progressed = this._consume()
      } catch (e) {
        // 帧解析不下去 = 这条管道上的字节对不齐了，后面的每一个响应都不可信。整条作废。
        this._failAll(e.message)
        try { this.child.kill() } catch (_) { /* 已经退了 */ }
        return
      }
      if (!progressed) break
    }
  }

  // 解析一步：响应头、定长 body 或一个 chunk。返回是否消耗了字节（false = 还要等数据）。
  _consume() {
    const w = this._onWire
    if (!w) return false
    if (!w.resp) {
      const he = this._buf.indexOf('\r\n\r\n')
      if (he < 0) return false
      const head = this._buf.slice(0, he).toString('latin1')
      // 帧头必须以状态行开头。不是 = 有别的字节混进了管道（宿主那边见 stdio_transport.claim_stdout），
      //   照常解析会把它当成一个响应交给排在前面的请求，之后每个请求都错位一格。
      if (!/^HTTP\/1\.\d \d{3}/.test(head)) {
        throw stdioError('ENGINE_STDIO_GARBLED',
          'engine ' + this.id + ' wrote non-HTTP bytes to its stdout pipe: ' +
          JSON.stringify(head.slice(0, 80)))
      }
      const statusCode = Number((/HTTP\/1\.\d\s+(\d+)/.exec(head) || [])[1] || 0)
      this._buf = this._buf.slice(he + 4)
      const chunked = /\bTransfer-Encoding:\s*chunked/i.test(head)
      if (chunked) {
        if (!w.streaming) {
          throw stdioError('ENGINE_STDIO_CHUNKED',
            'engine ' + this.id + ' replied chunked, but this request did not ask for a stream')
        }
        const stream = new PassThrough()
        w.resp = { chunked: true, state: 'size', left: 0, stream, finished: false }
        // 消费方提前销毁（客户端断开）：继续把管道上的剩余字节读干并丢掉，保持和下一个请求对齐。
        stream.on('close', () => {
          if (this._onWire === w && !w.resp.finished) w.discard = true
        })
        w.settleResolve({ statusCode, headers: head, stream })
        return true
      }
      const m = /content-length:\s*(\d+)/i.exec(head)
      const len = m ? Number(m[1]) : 0
      w.resp = { chunked: false, statusCode, headers: head, len }
      if (this._buf.length < len) return false
      const body = this._buf.slice(0, len)
      this._buf = this._buf.slice(len)
      const result = w.streaming
        ? { statusCode, headers: head, stream: Readable.from([body]) }
        : { statusCode, body, headers: head }
      this._finish(w, result)
      return true
    }
    const r = w.resp
    if (!r.chunked) {
      if (this._buf.length < r.len) return false
      const body = this._buf.slice(0, r.len)
      this._buf = this._buf.slice(r.len)
      const result = w.streaming
        ? { statusCode: r.statusCode, headers: r.headers, stream: Readable.from([body]) }
        : { statusCode: r.statusCode, body, headers: r.headers }
      this._finish(w, result)
      return true
    }
    for (;;) {
      if (r.state === 'size') {
        const nl = this._buf.indexOf('\r\n')
        if (nl < 0) return false
        const raw = this._buf.slice(0, nl).toString('latin1').split(';', 1)[0].trim()
        if (!/^[0-9a-fA-F]+$/.test(raw)) {
          throw stdioError('ENGINE_STDIO_GARBLED',
            'engine ' + this.id + ' wrote an invalid chunk size line: ' + JSON.stringify(raw.slice(0, 40)))
        }
        this._buf = this._buf.slice(nl + 2)
        const size = parseInt(raw, 16)
        if (size === 0) {
          r.state = 'end'
          continue
        }
        r.state = 'data'
        r.left = size
        continue
      }
      if (r.state === 'data') {
        if (!this._buf.length) return false
        const take = Math.min(r.left, this._buf.length)
        const data = this._buf.slice(0, take)
        this._buf = this._buf.slice(take)
        r.left -= take
        if (!w.discard && !r.stream.destroyed) r.stream.push(data)
        if (r.left === 0) r.state = 'crlf'
        else return false
        continue
      }
      if (r.state === 'crlf') {
        if (this._buf.length < 2) return false
        if (this._buf[0] !== 13 || this._buf[1] !== 10) {
          throw stdioError('ENGINE_STDIO_GARBLED',
            'engine ' + this.id + ' wrote a chunk not terminated by CRLF')
        }
        this._buf = this._buf.slice(2)
        r.state = 'size'
        continue
      }
      if (r.state === 'end') {
        // 终止块后面可能跟 trailer 行，以空行收尾；这里只有空行这一种（宿主不发 trailer）。
        if (this._buf.length < 2) return false
        if (this._buf[0] !== 13 || this._buf[1] !== 10) {
          throw stdioError('ENGINE_STDIO_GARBLED',
            'engine ' + this.id + ' wrote bytes after the chunked terminator')
        }
        this._buf = this._buf.slice(2)
        this._finish(w, { statusCode: r.statusCode, headers: r.headers, stream: r.stream })
        return true
      }
    }
  }

  _finish(w, result) {
    const r = w.resp
    if (r) r.finished = true
    if (this._onWire === w) this._onWire = null
    if (r && r.chunked && r.stream && !r.stream.destroyed) r.stream.push(null)
    if (!w.settled) w.settleResolve(result)
    this._pump()
  }

  // 管道空了就把队首写出去。
  _pump() {
    if (this._onWire || this._closed) return
    for (;;) {
      const w = this._queue.shift()
      if (!w) return
      if (w.settled) continue    // 排队时就超时了：从没写出去，不会有响应，直接丢
      this._onWire = w
      try {
        this.child.stdin.write(w.head)
        if (w.bodyBuf.length) this.child.stdin.write(w.bodyBuf)
      } catch (e) {
        this._failAll('engine ' + this.id + ' stdin write failed: ' + e.message)
      }
      return
    }
  }

  _enqueue(opts, streaming) {
    const method = (opts && opts.method) || 'GET'
    const urlPath = opts && opts.path
    const payload = opts ? opts.payload : null
    const timeoutMs = (opts && opts.timeoutMs) || 120000
    const headers = (opts && opts.headers) || {}
    const signal = (opts && opts.signal) || null
    if (this._closed) {
      return Promise.reject(stdioError('ENGINE_STDIO_CLOSED',
        this._closeReason || ('engine ' + this.id + ' exited')))
    }
    let bodyBuf
    if (payload == null) bodyBuf = Buffer.alloc(0)
    else if (Buffer.isBuffer(payload)) bodyBuf = payload
    else bodyBuf = Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload), 'utf8')

    const lines = [method + ' ' + urlPath + ' HTTP/1.1', 'Host: aurivox-stdio']
    for (const k of Object.keys(headers)) lines.push(k + ': ' + headers[k])
    if (bodyBuf.length) lines.push('Content-Type: application/json')
    lines.push('Content-Length: ' + bodyBuf.length)
    const head = lines.join('\r\n') + '\r\n\r\n'

    return new Promise((resolve, reject) => {
      const w = {
        head, bodyBuf, streaming, settled: false, discard: false, resp: null,
        resolve: null, reject: null,
      }
      let timer = null
      let onAbort = null
      const clear = () => {
        clearTimeout(timer)
        if (signal && onAbort) signal.removeEventListener('abort', onAbort)
      }
      w.settleResolve = (v) => {
        if (w.settled) return
        w.settled = true
        clear()
        resolve(v)
      }
      w.settleReject = (e) => {
        if (w.settled) return
        w.settled = true
        // 响应还没结束（迟到的或流式的）：后续字节照收但丢掉，保证下一条响应不错位。
        if (w.resp || streaming) w.discard = true
        clear()
        reject(e)
      }
      // 放弃 = 标记已结束并丢弃后续字节，不出队（见文件头）。
      timer = setTimeout(() => {
        w.settleReject(stdioError('ENGINE_STDIO_TIMEOUT',
          'engine ' + this.id + ' ' + urlPath + ' timed out after ' + timeoutMs + 'ms'))
      }, timeoutMs)
      if (signal) {
        if (signal.aborted) {
          clear()
          return reject(stdioError('ENGINE_STDIO_ABORTED', 'engine ' + this.id + ' ' + urlPath + ' aborted'))
        }
        onAbort = () => w.settleReject(stdioError('ENGINE_STDIO_ABORTED',
          'engine ' + this.id + ' ' + urlPath + ' aborted'))
        signal.addEventListener('abort', onAbort, { once: true })
      }
      this._queue.push(w)
      this._pump()
    })
  }

  /**
   * @param {object} opts  method, path, payload（对象 / 字符串 / Buffer）, timeoutMs, headers, signal
   * @returns {Promise<{statusCode:number, body:Buffer, headers:string}>}
   *   失败时 err.code：ENGINE_STDIO_CLOSED（进程退出 / 管道断了）、ENGINE_STDIO_TIMEOUT、ENGINE_STDIO_ABORTED
   */
  request(opts) {
    return this._enqueue(opts, false)
  }

  /**
   * 流式请求：响应头到达即 resolve，body 从 stream 增量读出。
   * Content-Length 响应会整段包成一条单块流；chunked 响应按块交出。
   * 超时只覆盖到响应头；消费方提前 destroy 不打断宿主，剩余字节读干丢弃。
   * @returns {Promise<{statusCode:number, headers:string, stream:import('node:stream').Readable}>}
   */
  requestStream(opts) {
    return this._enqueue(opts, true)
  }

  dispose() {
    this._failAll('engine ' + this.id + ' connection closed')
    try { this.child.stdin.end() } catch (e) { /* already closed */ }
  }
}

function attachStdioTransport(child, plan) {
  const conn = new StdioConnection(child, { id: plan && plan.id })
  child.stdioConn = conn
  return conn
}

module.exports = { StdioConnection, attachStdioTransport }
