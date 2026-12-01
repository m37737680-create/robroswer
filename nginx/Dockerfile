FROM nginx/nginx-unprivileged:alpine3.24

RUN rm -f /etc/nginx/conf.d/default.conf
COPY ./nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 8080

USER 101:101
