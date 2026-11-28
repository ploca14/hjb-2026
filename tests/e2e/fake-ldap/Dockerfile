FROM debian:bookworm-slim
RUN apt-get update \
    && echo 'slapd slapd/no_configuration boolean true' | debconf-set-selections \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends slapd ldap-utils openssl \
    && rm -rf /var/lib/apt/lists/*
COPY slapd.conf directory.ldif start.sh /fixture/
ENV LDAPTLS_CACERT=/ldap-ca/ca.crt
ENTRYPOINT ["sh", "/fixture/start.sh"]
