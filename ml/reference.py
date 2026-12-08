"""Run the repository TypeScript entry points without modifying the app."""
import subprocess

from ml.features import ROOT


def run_ts(script, *args):
    for base in (ROOT / 'ml', ROOT):
        register = base / 'node_modules/tsx/dist/cjs/index.cjs'
        if register.exists():
            subprocess.run(['node', '--require', register, ROOT / script, *map(str, args)], cwd=ROOT, check=True)
            return
    raise RuntimeError('Install tsx under ml/ or install the app dependencies')
