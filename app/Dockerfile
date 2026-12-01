FROM php:8.6-fpm-alpine3.24

RUN apk add --no-cache freetype libjpeg-turbo libpng \
	&& apk add --no-cache --virtual .php-build-deps $PHPIZE_DEPS \
		freetype-dev libjpeg-turbo-dev libpng-dev \
	&& docker-php-ext-configure gd --with-freetype --with-jpeg \
	&& docker-php-ext-install -j"$(nproc)" gd pdo_mysql \
	&& apk del .php-build-deps \
	&& sed -i -E 's|^;pid = .*|pid = /tmp/php-fpm.pid|' /usr/local/etc/php-fpm.conf

WORKDIR /var/www

EXPOSE 9000

USER 1001:1001
