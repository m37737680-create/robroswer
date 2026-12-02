FROM ubuntu:26.04

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update \
	&& apt-get install -y --no-install-recommends \
		build-essential \
		ca-certificates \
		cmake \
		git \
		libmariadb-dev \
		libmariadb-dev-compat \
		libpcre2-dev \
		libssl-dev \
		mariadb-client \
		rsync \
		zlib1g-dev \
	&& rm -rf /var/lib/apt/lists/* \
	&& groupadd --gid 1001 rathena \
	&& useradd --no-log-init --uid 1001 --gid 1001 \
		--home-dir /home/rathena --create-home --shell /usr/sbin/nologin rathena \
	&& install -d -o rathena -g rathena /rathena

WORKDIR /rathena

COPY entrypoint.sh /usr/local/bin/rathena-entrypoint
COPY pcre2-compat /usr/local/share/rathena-pcre2-compat
RUN sed -i 's/\r$//' /usr/local/bin/rathena-entrypoint \
	&& chmod 0555 /usr/local/bin/rathena-entrypoint

ENV HOME=/home/rathena

EXPOSE 5121 6121 6900

USER 1001:1001
ENTRYPOINT ["/usr/local/bin/rathena-entrypoint"]
