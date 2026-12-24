"""Run the family write races in a disposable PostgreSQL cluster using only a private local socket."""
import argparse
import os
from pathlib import Path
import shlex
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--postgres-bin', required=True, type=Path)
binary = parser.parse_args().postgres_bin.resolve(strict=True)
root = Path(__file__).resolve().parents[1]


def run(*args, **kwargs):
    subprocess.run(args, cwd=root, check=True, timeout=90, **kwargs)


# The Node test also refuses any non-fixture host. Never inherit a PG connection URL.
def rehearse(socket, *scenario):
    data = Path(socket) / 'data'
    run(binary / 'initdb', '-D', data, '-U', 'ouchi_fixture',
        '--auth-local=trust', '--auth-host=reject', '--no-locale', '-E', 'UTF8',
        stdout=subprocess.DEVNULL)
    options = shlex.join(['-k', socket, '-p', '5432', '-c', 'listen_addresses=', '-c', 'max_connections=12'])
    run(binary / 'pg_ctl', '-D', data, '-l', socket + '/log', '-o', options, '-w', 'start')
    try:
        run('node', 'tests/free-concurrent.native.mjs', *scenario,
            env={'PATH': os.environ['PATH'], 'FREE_TEST_SOCKET': socket})
    finally:
        run(binary / 'pg_ctl', '-D', data, '-m', 'fast', '-w', 'stop')


# Both tests require the original schema and create cluster-wide fixture roles.
for args in [(), ('retirement',)]:
    with tempfile.TemporaryDirectory(dir='/private/tmp', prefix='free-care-') as directory:
        rehearse(directory, *args)
