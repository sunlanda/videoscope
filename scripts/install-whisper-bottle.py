#!/usr/bin/env python3
"""不依赖 brew 本体，从清华镜像安装 whisper.cpp（含依赖）。

适用场景：`brew install whisper-cpp` 卡在 "Downloading Homebrew API data"，
或 bottle 解压时被 `sandbox-exec: Operation not permitted` 拦下。

流程：解析 formula API -> 递归依赖 -> 下载 bottle -> 解包到 Cellar
      -> 替换 @@HOMEBREW_PREFIX@@ 占位符 -> ad-hoc 重签 -> 建 opt/bin 链接

用法：
    python3 scripts/install-whisper-bottle.py            # 装 whisper.cpp
    python3 scripts/install-whisper-bottle.py --dry-run  # 只打印计划

注意：这样装出来的包 brew 数据库里没有记录。以后想交回 brew 管理，
先删掉 /opt/homebrew/Cellar/whisper.cpp 再 brew install。
"""
import json
import os
import subprocess
import sys

MIRROR = 'https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles'
PREFIX = '/opt/homebrew'
CELLAR = os.path.join(PREFIX, 'Cellar')
TAGS = ['arm64_tahoe', 'arm64_sequoia', 'arm64_sonoma', 'arm64_ventura']
# 不想污染 PATH 的二进制前缀（装完删链接，Cellar 里保留）
PRUNE = ('llama', 'parakeet')
DRY = '--dry-run' in sys.argv


def load_formulae():
    cache = '/tmp/homebrew-formula.jws.json'
    if not os.path.exists(cache):
        print('拉取 formula 索引 ...')
        subprocess.run(['curl', '-s', '--compressed', '--max-time', '120',
                        '-o', cache, f'{MIRROR}/api/formula.jws.json'], check=True)
    raw = json.load(open(cache))
    return {f['name']: f for f in json.loads(raw['payload'])}


def pick_tag(f):
    files = f.get('bottle', {}).get('stable', {}).get('files', {})
    for t in TAGS:
        if t in files:
            return t
    return None


def collect(name, formulae, seen):
    if name in seen:
        return seen
    f = formulae.get(name)
    if not f:
        print(f'  ! 索引里没有 {name}')
        return seen
    for dep in f.get('dependencies') or []:
        collect(dep, formulae, seen)
    seen.append(name)
    return seen


def download(name, f):
    version = f['versions']['stable']
    tag = pick_tag(f)
    if not tag:
        print(f'  ! {name} 没有 arm64 bottle')
        return None
    if os.path.isdir(os.path.join(CELLAR, name, version)):
        print(f'  = {name} {version} 已存在')
        return (name, version)
    url = f'{MIRROR}/{name}-{version}.{tag}.bottle.tar.gz'
    print(f'  ↓ {name} {version} ({tag})')
    if DRY:
        return None
    tmp = f'/tmp/{name}-{version}.bottle.tar.gz'
    if subprocess.run(['curl', '-sL', '--fail', '--max-time', '600', '-o', tmp, url]).returncode:
        print(f'  ! 下载失败：{url}')
        return None
    os.makedirs(CELLAR, exist_ok=True)
    if subprocess.run(['tar', '-xzf', tmp, '-C', CELLAR]).returncode:
        print(f'  ! 解包失败 {name}')
        return None
    os.unlink(tmp)
    return (name, version)


def is_macho(path):
    try:
        with open(path, 'rb') as f:
            magic = f.read(4)
    except Exception:
        return False
    return magic in (b'\xcf\xfa\xed\xfe', b'\xce\xfa\xed\xfe',
                     b'\xca\xfe\xba\xbe', b'\xca\xfe\xba\xbf')


def relocate(installed):
    """bottle 里留的是 @@HOMEBREW_PREFIX@@ 占位符，brew 装的时候会替换，这里手工做"""
    subs = [('@@HOMEBREW_PREFIX@@', PREFIX), ('@@HOMEBREW_CELLAR@@', CELLAR),
            ('@@HOMEBREW_REPOSITORY@@', PREFIX)]
    touched = []
    for name, _ in installed:
        for dirpath, _, files in os.walk(os.path.join(CELLAR, name)):
            for fn in files:
                path = os.path.join(dirpath, fn)
                if os.path.islink(path) or not is_macho(path):
                    continue
                out = subprocess.run(['otool', '-L', path], capture_output=True, text=True).stdout
                changed = False
                for line in out.splitlines()[1:]:
                    dep = line.strip().split(' (')[0]
                    new = dep
                    for a, b in subs:
                        new = new.replace(a, b)
                    if new != dep:
                        subprocess.run(['install_name_tool', '-change', dep, new, path],
                                       capture_output=True)
                        changed = True
                if changed:
                    touched.append(path)
    for path in touched:
        # 改过 Mach-O 后原签名失效，arm64 必须至少 ad-hoc 重签
        subprocess.run(['codesign', '--force', '--sign', '-', path], capture_output=True)
    print(f'  重定位/重签 {len(touched)} 个文件')


def link(installed):
    for name, version in installed:
        opt = os.path.join(PREFIX, 'opt', name)
        os.makedirs(os.path.dirname(opt), exist_ok=True)
        if os.path.islink(opt):
            os.unlink(opt)
        if not os.path.exists(opt):
            os.symlink(f'../Cellar/{name}/{version}', opt)
        bindir = os.path.join(CELLAR, name, version, 'bin')
        if not os.path.isdir(bindir):
            continue
        for exe in os.listdir(bindir):
            if not os.path.isfile(os.path.join(bindir, exe)):
                continue
            dst = os.path.join(PREFIX, 'bin', exe)
            if os.path.exists(dst) or os.path.islink(dst):
                continue
            if exe.startswith(PRUNE):
                continue
            os.symlink(f'../Cellar/{name}/{version}/bin/{exe}', dst)


def main():
    formulae = load_formulae()
    order = collect('whisper.cpp', formulae, [])
    print('安装顺序:', ' -> '.join(order))
    installed = [x for x in (download(n, formulae[n]) for n in order) if x]
    if DRY or not installed:
        return
    relocate(installed)
    link(installed)
    print('完成。验证：/opt/homebrew/bin/whisper-cli --help')


if __name__ == '__main__':
    main()
