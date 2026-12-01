FROM mariadb:13.1.2

RUN usermod -u 1000 mysql \
	&& install -d -o mysql -g mysql /run/mysqld \
	&& chown -R mysql:mysql /var/lib/mysql /run/mysqld

USER mysql