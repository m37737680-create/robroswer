FROM php:8.6-apache

ARG FLUXCP_UPSTREAM_REVISION=98cd4b8fd83228c11b36fb3d097b8e0f7c105a8d

LABEL org.opencontainers.image.source="https://github.com/rathena/FluxCP" \
    org.opencontainers.image.revision="${FLUXCP_UPSTREAM_REVISION}"

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libfreetype6-dev \
        libjpeg62-turbo-dev \
        libpng-dev \
        libtidy-dev \
    && docker-php-ext-configure gd --with-freetype --with-jpeg \
    && docker-php-ext-install -j"$(nproc)" gd mysqli pdo_mysql tidy \
    && a2enmod rewrite \
    && sed -i 's/^Listen 80$/Listen 8080/' /etc/apache2/ports.conf \
    && sed -i 's/<VirtualHost \*:80>/<VirtualHost *:8080>/' /etc/apache2/sites-available/000-default.conf \
    && printf 'display_errors=Off\nlog_errors=On\n' > /usr/local/etc/php/conf.d/zz-production.ini \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /var/www/html
COPY --chown=root:root . /var/www/html/

RUN mkdir -p /var/www/html/data/logs/schemas \
    && chown -R www-data:www-data /var/www/html/data \
    && chmod -R u+rwX,go-rwx /var/www/html/data

ENV APACHE_RUN_DIR=/tmp/apache2 \
    APACHE_PID_FILE=/tmp/apache2/apache2.pid \
    APACHE_LOCK_DIR=/tmp/apache2 \
    APACHE_LOG_DIR=/tmp

EXPOSE 8080

USER www-data
