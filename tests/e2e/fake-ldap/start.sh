#!/bin/sh
set -eu

fixture_dir=/tmp/rtcf-ldap
mkdir -p "$fixture_dir/db" /ldap-ca
openssl req -x509 -newkey rsa:2048 -nodes -days 7 -subj '/CN=RT-CareFlow demo LDAP CA' \
  -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' \
  -keyout "$fixture_dir/ca.key" -out "$fixture_dir/ca.crt" 2>/dev/null
openssl req -new -newkey rsa:2048 -nodes -subj '/CN=fake-ldap' \
  -keyout "$fixture_dir/server.key" -out "$fixture_dir/server.csr" 2>/dev/null
printf '%s\n' 'subjectAltName=DNS:fake-ldap,DNS:localhost' 'extendedKeyUsage=serverAuth' > "$fixture_dir/server.ext"
openssl x509 -req -days 7 -in "$fixture_dir/server.csr" -CA "$fixture_dir/ca.crt" -CAkey "$fixture_dir/ca.key" \
  -CAcreateserial -extfile "$fixture_dir/server.ext" -out "$fixture_dir/server.crt"
cp "$fixture_dir/ca.crt" /ldap-ca/ca.crt

if [ ! -f "$fixture_dir/db/data.mdb" ]; then
  slapadd -f /fixture/slapd.conf -l /fixture/directory.ldif
fi
exec slapd -f /fixture/slapd.conf -h 'ldaps:///' -d 0
