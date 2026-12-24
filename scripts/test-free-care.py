"""Isolated family concurrency or loopback HTTP tests. PostgreSQL only uses a local socket."""
import argparse
import os
from pathlib import Path
import shlex
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--postgres-bin', required=True, type=Path)
parser.add_argument('--postgrest', type=Path)
parser.add_argument('--auth-runtime', type=Path)
parser.add_argument('--library', type=Path, action='append', default=[])
parser.add_argument('--swift-client', type=Path)
args = parser.parse_args()
binary = args.postgres_bin.resolve(strict=True)
http = {}
if args.postgrest or args.swift_client or args.library or args.auth_runtime:
    if not args.postgrest or not args.swift_client or not args.auth_runtime:
        parser.error('--auth-runtime, --postgrest and --swift-client are required for the HTTP run')
    http['OUCHI_TEST_AUTH_RUNTIME'] = str(args.auth_runtime.resolve(strict=True))
    if not (args.auth_runtime / 'auth-server').is_file():
        parser.error('Prepared GoTrue executable missing')
    http['FREE_REST_BINARY'] = str(args.postgrest.resolve(strict=True))
    http['FREE_SWIFT_CLIENT'] = str(args.swift_client.resolve(strict=True))
    http['FREE_REST_LIBS'] = os.pathsep.join(str(p.resolve(strict=True)) for p in args.library)
root = Path(__file__).resolve().parents[1]


def run(*args, **kwargs):
    subprocess.run(args, cwd=root, check=True, timeout=90, **kwargs)


# The Node test also refuses any non-fixture host. Never inherit a PG connection URL.
def rehearse(socket, *scenario):
    data = Path(socket) / 'data'
    run(binary / 'initdb', '-D', data, '-U', 'ouchi_fixture',
        '--auth-local=trust', '--auth-host=reject', '--no-locale', '-E', 'UTF8',
        stdout=subprocess.DEVNULL)
    options = shlex.join(['-k', socket, '-p', '5432', '-c', 'listen_addresses=', '-c', 'max_connections=30' if http else 'max_connections=12'])
    run(binary / 'pg_ctl', '-D', data, '-l', socket + '/log', '-o', options, '-w', 'start')
    try:
        env = {'PATH': os.environ['PATH'], 'FREE_TEST_SOCKET': socket}
        if http:
            run('node', 'tests/free-family-http.native.mjs', env={**env, **http})
        else:
            run('node', 'tests/free-concurrent.native.mjs', *scenario, env=env)
    finally:
        run(binary / 'pg_ctl', '-D', data, '-m', 'fast', '-w', 'stop')


# Both tests require the original schema and create cluster-wide fixture roles.
for scenario in ([()] if http else [(), ('retirement',)]):
    prefix = 'ouchi-scoped-pg-' if http else 'free-care-'
    with tempfile.TemporaryDirectory(dir='/private/tmp', prefix=prefix) as directory:
        if http:
            directory = os.path.join(directory, 's')
            os.mkdir(directory, mode=0o700)
        rehearse(directory, *scenario)
