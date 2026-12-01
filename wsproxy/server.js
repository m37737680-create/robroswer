'use strict';

const http = require('node:http');
const net = require('node:net');
const { WebSocket, WebSocketServer } = require('ws');

function readPort(name) {
	const port = Number(process.env[name]);
	if (!Number.isInteger(port) || port < 1 || port > 65535) {
		throw new Error(`${name} must be a valid TCP port`);
	}
	return port;
}

const gameHost = process.env.GAME_HOST || 'serve';
if (!/^[a-z0-9.-]+$/i.test(gameHost)) {
	throw new Error('GAME_HOST must be a valid Docker DNS name');
}

const listenPort = readPort('WSPROXY_PORT');
const allowedPorts = new Set([
	readPort('LOGIN_PORT'),
	readPort('CHAR_PORT'),
	readPort('MAP_PORT')
]);
const webSocketServer = new WebSocketServer({ noServer: true, perMessageDeflate: false });

const server = http.createServer((request, response) => {
	if (request.method === 'GET' && request.url === '/healthz') {
		response.writeHead(200, { 'Content-Type': 'text/plain' });
		response.end('ok\n');
		return;
	}

	response.writeHead(404);
	response.end('Not found\n');
});

server.on('upgrade', (request, socket, head) => {
	let target;
	try {
		const pathname = new URL(request.url, 'http://wsproxy').pathname.replace(/\/+$/, '');
		const match = /^\/([a-z0-9.-]+):(\d+)$/i.exec(pathname);
		const port = match ? Number(match[2]) : NaN;
		if (!match || match[1].toLowerCase() !== gameHost.toLowerCase() || !allowedPorts.has(port)) {
			socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
			return;
		}
		target = { host: gameHost, port };
	} catch {
		socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
		return;
	}

	const upstream = net.createConnection(target);
	let upgraded = false;
	const connectTimeout = setTimeout(() => {
		if (!upgraded) {
			socket.end('HTTP/1.1 504 Gateway Timeout\r\nConnection: close\r\n\r\n');
			upstream.destroy();
		}
	}, 5000);

	upstream.once('connect', () => {
		clearTimeout(connectTimeout);
		upstream.pause();
		webSocketServer.handleUpgrade(request, socket, head, client => {
			upgraded = true;
			client.on('message', (data, isBinary) => {
				if (upstream.destroyed) return;
				upstream.write(isBinary ? data : Buffer.from(data));
			});
			client.on('close', () => upstream.destroy());
			client.on('error', () => upstream.destroy());

			upstream.on('data', data => {
				if (client.readyState === WebSocket.OPEN) {
					client.send(data, { binary: true }, error => {
						if (error) upstream.destroy();
					});
				}
			});
			upstream.once('close', () => {
				if (client.readyState === WebSocket.OPEN) client.close();
			});
			upstream.once('error', error => {
				console.error(`TCP connection to ${target.host}:${target.port} failed: ${error.message}`);
				if (client.readyState === WebSocket.OPEN) client.close(1011, 'Game server connection failed');
			});

			console.log(`WebSocket connected to ${target.host}:${target.port}`);
			upstream.resume();
		});
	});

	upstream.once('error', error => {
		clearTimeout(connectTimeout);
		if (!upgraded && !socket.destroyed) {
			socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
		}
		console.error(`TCP connection to ${target.host}:${target.port} failed: ${error.message}`);
	});
});

server.listen(listenPort, '0.0.0.0', () => {
	console.log(`WebSocket TCP proxy listening on port ${listenPort}; allowed target ${gameHost}:${[...allowedPorts].join(',')}`);
});
