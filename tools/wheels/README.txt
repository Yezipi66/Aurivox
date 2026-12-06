tools/wheels/
=============
放"需要编译环境"才能安装的 Python 轮子(.whl),让最终用户无需 C/C++ 编译器
即可离线安装它们。

由 tools/build/02_make_wheelhouse.bat 生成(在装有 VS2026 Build Tools 的机器上运行):
    - jieba_fast==0.53
    - pyopenjtalk==0.3.4

另外还有一个来路不同的:
    - opencc==1.4.2:不是本机编译出来的,是 `pip wheel --no-deps opencc==1.4.2`
      直接从 PyPI 下载到的现成轮子。PyPI 从这个版本起已经提供 cp311/win_amd64 预编译包,
      不需要 C/C++ 编译器。gpt-sovits 的 requirements.txt 里这一条带了
      `--no-binary=opencc`(上游要求源码编译),实际安装时这条约束会不会盖过
      find-links 里现成的这份轮子,已经拿真实安装验证过:会盖过。uv 严格遵守
      --no-binary=opencc,无视 --find-links 里现成的这份轮子,仍旧从源码编译。
      这份 .whl 目前只是留着备查,并不会被向导的安装命令实际用上;要让这个包
      免编译安装,只能去掉上游这一条约束(风险自担)或者保证本机编译环境可用。

其余依赖在部署(tools/deploy/bootstrap.js)时从 PyPI 联网安装,PyPI 有现成 cp311 wheel。
部署时的安装命令会自动带上  --find-links tools\wheels  优先使用这里的轮子。

注意:轮子是 cp311 / win_amd64 专用,必须与内嵌 Python 3.11 的 ABI 一致。
