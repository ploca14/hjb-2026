#!/usr/bin/env bash
# Throwaway hospital CA + one server certificate for the test services (aria.test, mail.test, db.test).
# Output: tools/ca-test/pki/ (git-ignored). The CA goes to ../../certs/ in run.sh, the server files are mounted by
# docker-compose.ca-test.yml. For testing only: never use these keys anywhere real.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf pki && mkdir pki && cd pki
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=Test Hospital CA" -keyout ca.key -out ca.crt 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=aria.test" -keyout server.key.pk8 -out server.csr 2>/dev/null
printf 'subjectAltName=DNS:aria.test,DNS:mail.test,DNS:db.test\nextendedKeyUsage=serverAuth\nkeyUsage=digitalSignature,keyEncipherment\n' > ext.cnf
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 30 -extfile ext.cnf -out server.crt 2>/dev/null
# SQL Server wants the traditional RSA key format and a key readable by its user (mssql, uid 10001): test key only.
openssl rsa -in server.key.pk8 -traditional -out server.key 2>/dev/null || openssl rsa -in server.key.pk8 -out server.key 2>/dev/null # LibreSSL has no -traditional and already writes it
chmod 644 server.key ca.key
cp ../mssql.conf mssql.conf && chmod 666 mssql.conf
openssl verify -CAfile ca.crt server.crt
