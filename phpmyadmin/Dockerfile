FROM phpmyadmin:5.2.3-apache AS phpmyadmin-source

FROM composer:2 AS composer

FROM php:8.6-apache

RUN apt-get update \
	&& apt-get install -y --no-install-recommends \
		git \
		libbz2-dev \
		libfreetype6-dev \
		libjpeg62-turbo-dev \
		libonig-dev \
		libpng-dev \
		libzip-dev \
	&& docker-php-ext-configure gd --with-freetype --with-jpeg \
	&& docker-php-ext-install -j"$(nproc)" bz2 gd gettext mbstring mysqli pdo_mysql zip \
	&& a2enmod rewrite \
	&& rm -rf /var/lib/apt/lists/*

COPY --from=phpmyadmin-source --chown=www-data:www-data /var/www/html /var/www/html
COPY --from=phpmyadmin-source --chown=www-data:www-data /etc/phpmyadmin /etc/phpmyadmin
COPY --from=phpmyadmin-source /docker-entrypoint.sh /docker-entrypoint.sh
COPY --from=composer /usr/bin/composer /usr/local/bin/composer

RUN sed -i 's/^Listen 80$/Listen 8080/' /etc/apache2/ports.conf \
	&& sed -i 's/<VirtualHost \*:80>/<VirtualHost *:8080>/' /etc/apache2/sites-enabled/000-default.conf \
	&& COMPOSER_ALLOW_SUPERUSER=1 composer require --no-interaction --no-progress --no-update slim/psr7:1.8.1 \
	&& COMPOSER_ALLOW_SUPERUSER=1 composer update --no-dev --no-interaction --no-progress --no-scripts --no-plugins --with-dependencies slim/psr7 \
	&& rm -f /usr/local/bin/composer \
	&& secret="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')" \
	&& printf "<?php\n\$cfg['blowfish_secret'] = '%s';\n" "$secret" > /etc/phpmyadmin/config.secret.inc.php \
	&& touch /etc/phpmyadmin/config.user.inc.php \
	&& chown www-data:www-data /etc/phpmyadmin/config.secret.inc.php /etc/phpmyadmin/config.user.inc.php \
	&& chmod 0400 /etc/phpmyadmin/config.secret.inc.php \
	&& printf 'display_errors=Off\nlog_errors=On\nsession.save_path=/tmp\n' > /usr/local/etc/php/conf.d/zz-production.ini \
	&& apt-get purge -y --auto-remove git \
	&& rm -rf /var/lib/apt/lists/* \
	&& chmod 0400 /etc/phpmyadmin/config.user.inc.php

ENV APACHE_RUN_DIR=/tmp/apache2 \
	APACHE_PID_FILE=/tmp/apache2/apache2.pid \
	APACHE_LOCK_DIR=/tmp/apache2 \
	APACHE_LOG_DIR=/tmp

EXPOSE 8080

USER www-data
