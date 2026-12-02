/**
 * UI/Components/MobileUI/MobileUI.js
 *
 * Mobile/Touchscreen assist UI
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
+ */

import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import Preferences from 'Core/Preferences.js';
import Client from 'Core/Client.js';
import Session from 'Engine/SessionStorage.js';
import Renderer from 'Renderer/Renderer.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PACKET from 'Network/PacketStructure.js';
import DB from 'DB/DBManager.js';
import SkillInfo from 'DB/Skills/SkillInfo.js';
import EntityManager from 'Renderer/EntityManager.js';
import Network from 'Network/NetworkManager.js';
import PathFinding from 'Utils/PathFinding.js';
import Altitude from 'Renderer/Map/Altitude.js';
import Events from 'Core/Events.js';
import htmlText from './MobileUI.html?raw';
import cssText from './MobileUI.css?raw';
import glMatrix from 'Vendors/gl-matrix.js';
import Camera from 'Renderer/Camera.js';
import _KEYS from 'Controls/KeyEventHandler.js'; // Currently unused, preserved for future development
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import ShortCut from 'UI/Components/ShortCut/ShortCut.js';
import ProcessCommand from 'Controls/ProcessCommand.js';

const vec2 = glMatrix.vec2;
const mat2 = glMatrix.mat2;

// Object to initialize
const direction = vec2.create();
const rotate = mat2.create();

//Memory
const targetPos = [0, 0];

let movementTimer = null; // Timer for continuous joystick movement

/**
 * Create Component
 */
const MobileUI = new GUIComponent('MobileUI', cssText);

MobileUI.render = () => htmlText;

/**
 * @var {Preferences} window preferences
 */
const _preferences = Preferences.get(
	'MobileUI',
	{
		x: 0,
		y: 0,
		zIndex: 1000,
		width: window.innerWidth,
		height: window.innerHeight,
		show: false
	},
	1.0
);

let showButtons = false;
let autoTargetTimer;
let activeShortcutRow = 0;
let shortcutUpdateHooked = false;
const C_AUTOTARGET_DELAY = 500;
const C_TOUCH_CLICK_GUARD = 750;
const C_SHORTCUT_DRAG_DELAY = 350;
const C_SHORTCUT_DRAG_DISTANCE = 10;
const MOBILE_SHORTCUT_BUTTON_GROUPS = [
	Array.from({ length: 9 }, (_, i) => `#f${i + 1}Button`),
	Array.from({ length: 9 }, (_, i) => `#n${i + 1}Button`),
	['#qButton', '#wButton', '#eButton', '#rButton', '#tButton', '#yButton', '#uButton', '#iButton', '#oButton'],
	['#aButton', '#sButton', '#dButton', '#fButton', '#gButton', '#hButton', '#jButton', '#kButton', '#lButton']
];

let centerX, centerY;
let maxDistance = 0;
let normalizedX = 0;
let normalizedY = 0;

// Joystick element references (captured in setupJoystick)
let _joystickBase = null;
let _joystickThumb = null;

/**
 * Helper to bind click+touchstart on an element
 */
function bindButton(root, selector, handler) {
	const el = root.querySelector(selector);
	if (el) {
		let touchHandled = false;
		let releaseTimer = null;

		const clearGuard = () => {
			if (releaseTimer !== null) {
				clearTimeout(releaseTimer);
				releaseTimer = null;
			}
		};

		const releaseGuard = () => {
			clearGuard();
			releaseTimer = setTimeout(() => {
				releaseTimer = null;
				touchHandled = false;
			}, C_TOUCH_CLICK_GUARD);
		};

		el.addEventListener('click', event => {
			if (touchHandled) {
				touchHandled = false;
				clearGuard();
				event.preventDefault();
				event.stopImmediatePropagation();
				return;
			}
			handler(event);
		});
		el.addEventListener('touchstart', event => {
			touchHandled = true;
			clearGuard();
			handler(event);
		});
		el.addEventListener('touchend', releaseGuard);
		el.addEventListener('touchcancel', releaseGuard);
	}
}

function renderMobileShortcutButtons() {
	const root = MobileUI.getRoot();
	const shortcut = ShortCut;
	const shortcutList = shortcut?.getList?.() || [];
	const page = activeShortcutRow;
	const buttonGroup = MOBILE_SHORTCUT_BUTTON_GROUPS[page];

	for (let slot = 0; slot < 9; slot++) {
		const button = root.querySelector(buttonGroup[slot]);
		if (!button) {
			continue;
		}

		const index = page * 9 + slot;
		const icon = button.querySelector('.mobile-shortcut-icon');
		const shortcutEntry = shortcutList[index];
		const shortcutKey =
			shortcutEntry?.ID ? `${shortcutEntry.isSkill ? 'skill' : 'item'}:${shortcutEntry.ID}` : '';
		button.dataset.shortcutIndex = String(index);
		button.dataset.shortcutKey = shortcutKey;
		button.setAttribute('aria-label', `Shortcut ${index + 1}`);

		if (icon) {
			icon.style.backgroundImage = '';
		}

		if (!shortcutEntry || !shortcutEntry.ID || (shortcutEntry.isSkill && !shortcutEntry.count)) {
			continue;
		}

		let file;
		let name;
		if (shortcutEntry.isSkill) {
			const skill = SkillInfo[shortcutEntry.ID];
			if (skill) {
				file = skill.Name;
				name = skill.SkillName;
			}
		} else {
			const item = Inventory.getUI().getItemById(shortcutEntry.ID);
			if (item) {
				const info = DB.getItemInfo(shortcutEntry.ID);
				file = item.IsIdentified ? info.identifiedResourceName : info.unidentifiedResourceName;
				name = DB.getItemName(item);
			}
		}

		if (!file) {
			continue;
		}

		if (name) {
			button.setAttribute('aria-label', `Shortcut ${index + 1}: ${name}`);
		}

		Client.loadFile(`${DB.INTERFACE_PATH}item/${file}.bmp`, url => {
			if (
				icon &&
				icon.isConnected &&
				activeShortcutRow === page &&
				button.dataset.shortcutIndex === String(index) &&
				button.dataset.shortcutKey === shortcutKey
			) {
				icon.style.backgroundImage = `url("${url}")`;
			}
		});
	}

	const indicator = root.querySelector('#switchshorcutButton .shortcut-page-indicator');
	if (indicator) {
		indicator.textContent = `${page + 1}/4`;
	}
}

function updateShortcutButtonVisibility() {
	const root = MobileUI.getRoot();

	MOBILE_SHORTCUT_BUTTON_GROUPS.forEach((group, groupIndex) => {
		group.forEach(selector => {
			const button = root.querySelector(selector);
			if (button) {
				button.classList.toggle('disabled', !showButtons || groupIndex !== activeShortcutRow);
			}
		});
	});
}

function executeMobileShortcut(slot) {
	const index = activeShortcutRow * 9 + slot;
	const entry = ShortCut.getList()[index];
	if (!entry || !entry.ID || (entry.isSkill && !entry.count)) {
		return;
	}

	const focusedTarget = entry.isSkill && EntityManager.getFocusEntity();
	const touchTargeting = Session.TouchTargeting;
	if (focusedTarget && focusedTarget.action !== focusedTarget.ACTION.DIE) {
		Session.TouchTargeting = true;
	}

	try {
		ShortCut.onShortCut({ cmd: `EXECUTE${index}` });
	} finally {
		Session.TouchTargeting = touchTargeting;
	}
}

function findShortcutDropIndex(x, y) {
	const root = MobileUI.getRoot();
	let nearestIndex = null;
	let nearestDistance = Infinity;

	for (const button of root.querySelectorAll('.mobile-shortcut-button')) {
		if (button.classList.contains('disabled') || getComputedStyle(button).visibility === 'hidden') {
			continue;
		}

		const rect = button.getBoundingClientRect();
		if (!rect.width || !rect.height) {
			continue;
		}

		const inside =
			x >= rect.left - 10 &&
			x <= rect.right + 10 &&
			y >= rect.top - 10 &&
			y <= rect.bottom + 10;
		if (!inside) {
			continue;
		}

		const dx = x - (rect.left + rect.width / 2);
		const dy = y - (rect.top + rect.height / 2);
		const distance = Math.hypot(dx, dy);
		if (distance < nearestDistance) {
			nearestIndex = Number(button.dataset.shortcutIndex);
			nearestDistance = distance;
		}
	}

	if (nearestIndex !== null && Number.isInteger(nearestIndex)) {
		return nearestIndex;
	}

	const shortcutRoot = ShortCut.getRoot();
	for (const slot of shortcutRoot.querySelectorAll('.container')) {
		const rect = slot.getBoundingClientRect();
		if (!rect.width || !rect.height) {
			continue;
		}

		if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
			const index = Number(slot.dataset.index);
			if (Number.isInteger(index)) {
				return index;
			}
		}
	}

	return null;
}

function dispatchShortcutDrop(index, dragData) {
	const target = ShortCut.getRoot().querySelector(`.container[data-index="${index}"]`);
	if (!target) {
		return false;
	}

	const serialized = JSON.stringify(dragData);
	const dropEvent = new Event('drop', { bubbles: true, cancelable: true });
	dropEvent.dataTransfer = {
		getData(type) {
			return type === 'Text' || type === 'text/plain' ? serialized : '';
		}
	};
	target.dispatchEvent(dropEvent);
	return true;
}

function bindMobileShortcutButton(button, slot) {
	let touchId = null;
	let holdTimer = null;
	let dragging = false;
	let startX = 0;
	let startY = 0;
	let ghost = null;
	let suppressClickUntil = 0;

	function clearDragState() {
		if (holdTimer !== null) {
			clearTimeout(holdTimer);
			holdTimer = null;
		}
		if (ghost) {
			ghost.remove();
			ghost = null;
		}
		button.classList.remove('mobile-shortcut-dragging');
		if (dragging) {
			delete window._OBJ_DRAG_;
		}
		dragging = false;
		touchId = null;
	}

	function moveGhost(x, y) {
		if (ghost) {
			ghost.style.left = `${x - 24}px`;
			ghost.style.top = `${y - 24}px`;
		}
	}

	button.addEventListener('touchstart', event => {
		if (!event.changedTouches.length) {
			return;
		}

		const touch = event.changedTouches[0];
		touchId = touch.identifier;
		startX = touch.clientX;
		startY = touch.clientY;
		holdTimer = setTimeout(() => {
			const index = Number(button.dataset.shortcutIndex);
			const entry = ShortCut.getList()[index];
			if (!entry || !entry.ID || (entry.isSkill && !entry.count)) {
				holdTimer = null;
				return;
			}

			dragging = true;
			button.classList.add('mobile-shortcut-dragging');
			window._OBJ_DRAG_ = {
				type: entry.isSkill ? 'skill' : 'item',
				from: 'ShortCut',
				index,
				data: { ...entry }
			};

			ghost = document.createElement('div');
			ghost.className = 'mobile-shortcut-drag-ghost';
			ghost.style.backgroundImage = button.querySelector('.mobile-shortcut-icon')?.style.backgroundImage || '';
			ghost.textContent = button.querySelector('.mobile-shortcut-label')?.textContent || '';
			MobileUI.getRoot().appendChild(ghost);
			moveGhost(startX, startY);
			holdTimer = null;
		}, C_SHORTCUT_DRAG_DELAY);
	});

	button.addEventListener(
		'touchmove',
		event => {
			const touch = Array.from(event.touches).find(item => item.identifier === touchId);
			if (!touch) {
				return;
			}

			if (dragging) {
				event.preventDefault();
				moveGhost(touch.clientX, touch.clientY);
				return;
			}

			const dx = touch.clientX - startX;
			const dy = touch.clientY - startY;
			if (dx * dx + dy * dy > C_SHORTCUT_DRAG_DISTANCE * C_SHORTCUT_DRAG_DISTANCE) {
				if (holdTimer !== null) {
					clearTimeout(holdTimer);
					holdTimer = null;
				}
			}
		},
		{ passive: false }
	);

	button.addEventListener(
		'touchend',
		event => {
			const touch = Array.from(event.changedTouches).find(item => item.identifier === touchId);
			if (!touch) {
				return;
			}

			event.preventDefault();
			suppressClickUntil = Date.now() + C_TOUCH_CLICK_GUARD;
			if (dragging) {
				const sourceIndex = Number(button.dataset.shortcutIndex);
				const dragData = window._OBJ_DRAG_;
				const sourceEntry = ShortCut.getList()[sourceIndex];
				if (
					dragData &&
					dragData.data &&
					sourceEntry &&
					sourceEntry.ID === dragData.data.ID &&
					Boolean(sourceEntry.isSkill) === Boolean(dragData.data.isSkill)
				) {
					const targetIndex = findShortcutDropIndex(touch.clientX, touch.clientY);
					if (targetIndex === null) {
						ShortCut.removeAtIndex(sourceIndex);
					} else if (targetIndex !== sourceIndex) {
						dispatchShortcutDrop(targetIndex, dragData);
					}
				}
			} else {
				executeMobileShortcut(slot);
			}
			clearDragState();
		},
		{ passive: false }
	);

	button.addEventListener('touchcancel', clearDragState);
	button.addEventListener('click', event => {
		if (Date.now() < suppressClickUntil) {
			event.preventDefault();
			event.stopImmediatePropagation();
			return;
		}
		executeMobileShortcut(slot);
	});
}

/**
 * Initialize UI
 */
MobileUI.init = function init() {
	const root = MobileUI.getRoot();

	document.body.addEventListener('mobile-chat-closed', () => setMobileChatButtonState(false));

	bindButton(root, '#toggleUIButton', e => {
		toggleButtons();
		stopPropagation(e);
	});
	MOBILE_SHORTCUT_BUTTON_GROUPS.forEach(group => {
		group.forEach((selector, slot) => {
			const button = root.querySelector(selector);
			if (button) {
				bindMobileShortcutButton(button, slot);
			}
		});
	});

	if (!shortcutUpdateHooked) {
		const previousOnUpdate = ShortCut.onUpdate;
		ShortCut.onUpdate = (...args) => {
			if (previousOnUpdate) {
				previousOnUpdate(...args);
			}
			renderMobileShortcutButtons();
		};
		shortcutUpdateHooked = true;
	}
	renderMobileShortcutButtons();
	updateShortcutButtonVisibility();

	bindButton(root, '#f10Button', e => {
		logKeyPress(121);
		stopPropagation(e);
	});
	bindButton(root, '#f12Button', e => {
		logKeyPress(123);
		stopPropagation(e);
	});
	bindButton(root, '#insButton', e => {
		ProcessCommand.processCommand.call(ChatBox, 'sit');
		stopPropagation(e);
	});

	bindButton(root, '#emoticonsButton', e => {
		UIManager.getComponent('Emoticons').onShortCut({ cmd: 'TOGGLE' });
		stopPropagation(e);
	});

	bindButton(root, '#toggleStatusButton', e => {
		toggleStatus();
		stopPropagation(e);
	});
	bindButton(root, '#toggleTargetingButton', e => {
		toggleTouchTargeting();
		stopPropagation(e);
	});
	bindButton(root, '#toggleAutoFollowButton', e => {
		toggleAutoFollow();
		stopPropagation(e);
	});
	bindButton(root, '#toggleAutoTargetButton', e => {
		toggleAutoTargeting();
		stopPropagation(e);
	});

	bindButton(root, '#attackButton', e => {
		attackTargeted();
		stopPropagation(e);
	});

	bindButton(root, '#pickupButton', e => {
		pickUpItem();
		stopPropagation(e);
	});

	bindButton(root, '#chatToggleButton', e => {
		toggleMobileChatLog();
		stopPropagation(e);
	});

	bindButton(root, '#switchshorcutButton', e => {
		switchSkillButtons();
		stopPropagation(e);
	});

	// Press effect for .buttons and .FButton
	root.querySelectorAll('.buttons').forEach(btn => {
		btn.addEventListener('mousedown', e => e.target.classList.add('pressed'));
		btn.addEventListener('touchstart', e => e.target.classList.add('pressed'));
		btn.addEventListener('mouseup', e => e.target.classList.remove('pressed'));
		btn.addEventListener('touchend', e => e.target.classList.remove('pressed'));
	});

	root.querySelectorAll('.FButton').forEach(btn => {
		btn.addEventListener('mousedown', e => e.target.classList.add('pressed'));
		btn.addEventListener('touchstart', e => e.target.classList.add('pressed'));
		btn.addEventListener('mouseup', e => e.target.classList.remove('pressed'));
		btn.addEventListener('touchend', e => e.target.classList.remove('pressed'));
	});

	// Initialize the joystick - MicromeX
	setupJoystick();
};

/**
 * Logs the key press to the console and performs the key press action.
 * @param {number} keyCode - The key code of the pressed key.
 */
function logKeyPress(keyCode) {
	keyPress(keyCode);
}

/**
 * Emulates a keypress event
 *
 * @param {number} keyId
 */
function keyPress(k) {
	const roWindow = window;
	roWindow.document.getElementsByTagName('body')[0].focus();
	roWindow.dispatchEvent(
		new KeyboardEvent('keydown', {
			keyCode: k,
			which: k
		})
	);
}

/**
 * Toggles MobileUI button bars visibility (and thus buttons)
 */
function toggleButtons() {
	const root = MobileUI.getRoot();

	if (showButtons) {
		// Hide all bars and buttons
		[
			'#leftBar',
			'#rightBar',
			'#joystickContainer',
			'#buttonContainer',
			'#attackButton',
			'#pickupButton',
			'#chatToggleButton',
			'#switchshorcutButton'
		].forEach(sel => {
			const el = root.querySelector(sel);
			if (el) {
				el.classList.add('disabled');
			}
		});

		if (Session.TouchTargeting) {
			toggleTouchTargeting();
		}

		showButtons = false;
		updateShortcutButtonVisibility();
	} else {
		[
			'#leftBar',
			'#rightBar',
			'#joystickContainer',
			'#buttonContainer',
			'#attackButton',
			'#pickupButton',
			'#chatToggleButton',
			'#switchshorcutButton'
		].forEach(sel => {
			const el = root.querySelector(sel);
			if (el) {
				el.classList.remove('disabled');
			}
		});

		showButtons = true;
		updateShortcutButtonVisibility();
	}
}

/**
 * Toggles switch skill
 */
function switchSkillButtons() {
	activeShortcutRow = (activeShortcutRow + 1) % 4;
	updateShortcutButtonVisibility();
	renderMobileShortcutButtons();
}

/**
 * Toggles status view
 */
function toggleStatus() {
	// StatusIcons is a separate component outside this shadow DOM
	const statusIcons = document.querySelector('#StatusIcons');
	if (statusIcons) {
		statusIcons.style.display = statusIcons.style.display === 'none' ? '' : 'none';
	}
}

function toggleMobileChatLog() {
	if (!ChatBox.__active) {
		ChatBox.append();
	}

	const opening = !document.body.classList.contains('mobile-chat-open');
	document.body.classList.toggle('mobile-chat-open', opening);
	ChatBox._host?.classList.toggle('mobile-chat-open', opening);
	if (opening) {
		ChatBox.ui.show();
	} else {
		ChatBox.ui.hide();
	}

	setMobileChatButtonState(opening);
}

function setMobileChatButtonState(open) {
	const button = MobileUI.getRoot().querySelector('#chatToggleButton');
	if (button) {
		button.setAttribute('aria-label', open ? 'Chiudi chat' : 'Apri chat');
		button.setAttribute('title', open ? 'Chiudi chat' : 'Apri chat');
		button.classList.toggle('active', open);
	}
}

function setMobileComponentStyles(enabled) {
	const chatHost = ChatBox._host;
	const autoCombat = UIManager.components.AutoCombat;

	for (const component of Object.values(UIManager.components)) {
		component?._host?.classList.toggle('mobile-ui-enabled', enabled);
	}

	UIManager.components.Mail?.onMobileModeChange?.(enabled);
	chatHost?.classList.toggle('mobile-ui-enabled', enabled);
	chatHost?.classList.toggle(
		'mobile-chat-open',
		enabled && document.body.classList.contains('mobile-chat-open')
	);
	autoCombat?._host?.classList.toggle('mobile-ui-enabled', enabled);
}

/**
 * Toggles touch targeting
 */
function toggleTouchTargeting() {
	const root = MobileUI.getRoot();

	if (Session.TouchTargeting) {
		root.querySelector('#toggleTargetingButton').classList.remove('active');
		root.querySelector('#toggleAutoFollowButton').classList.add('disabled');
		root.querySelector('#toggleAutoTargetButton').classList.add('disabled');

		if (Session.AutoTargeting) {
			toggleAutoTargeting();
		}

		Session.TouchTargeting = false;
	} else {
		root.querySelector('#toggleTargetingButton').classList.add('active');
		root.querySelector('#toggleAutoFollowButton').classList.remove('disabled');
		root.querySelector('#toggleAutoTargetButton').classList.remove('disabled');

		Session.TouchTargeting = true;
	}
}

/**
 * Toggles automatic targeting
 */
function toggleAutoTargeting() {
	const root = MobileUI.getRoot();

	if (Session.AutoTargeting) {
		root.querySelector('#toggleAutoTargetButton').classList.remove('active');
		Session.AutoTargeting = false;
	} else {
		root.querySelector('#toggleAutoTargetButton').classList.add('active');
		Session.AutoTargeting = true;
		autoTarget();
	}
}

/**
 * Toggles auto follow
 */
function toggleAutoFollow() {
	const root = MobileUI.getRoot();

	if (Session.autoFollow) {
		root.querySelector('#toggleAutoFollowButton').classList.remove('active');
		Session.autoFollow = false;
	} else {
		const entityFocus = EntityManager.getFocusEntity();
		if (entityFocus) {
			root.querySelector('#toggleAutoFollowButton').classList.add('active');
			Session.autoFollow = true;
			Session.autoFollowTarget = entityFocus;
			onAutoFollow();
		}
	}
}

/**
 * Attacks a targeted enemy (if present)
 */
function attackTargeted() {
	const main = Session.Entity;
	let pkt;

	let entityFocus = EntityManager.getFocusEntity();

	if (!entityFocus || entityFocus.action === entityFocus.ACTION.DIE) {
		autoTarget();
		entityFocus = EntityManager.getFocusEntity();
	}

	if (entityFocus) {
		const out = [];
		const count = PathFinding.search(
			main.position[0] | 0,
			main.position[1] | 0,
			entityFocus.position[0] | 0,
			entityFocus.position[1] | 0,
			main.attack_range + 1,
			out
		);

		if (!count) {
			return true;
		}

		if (PACKETVER.value >= 20180307) {
			pkt = new PACKET.CZ.REQUEST_ACT2();
		} else {
			pkt = new PACKET.CZ.REQUEST_ACT();
		}
		pkt.action = 7;
		pkt.targetGID = entityFocus.GID;

		if (count < 2) {
			Network.sendPacket(pkt);
			return true;
		}

		Session.moveAction = pkt;

		if (PACKETVER.value >= 20180307) {
			pkt = new PACKET.CZ.REQUEST_MOVE2();
		} else {
			pkt = new PACKET.CZ.REQUEST_MOVE();
		}
		pkt.dest[0] = out[(count - 1) * 2 + 0];
		pkt.dest[1] = out[(count - 1) * 2 + 1];
		Network.sendPacket(pkt);
	}
}

/**
 * Automatically targeting the closest enemy
 */
function autoTarget() {
	const Player = Session.Entity;

	const entityFocus = EntityManager.getFocusEntity();

	const closestEntity = EntityManager.getClosestEntity(Player, Session.Entity.constructor.TYPE_MOB);

	if (closestEntity) {
		if (entityFocus && closestEntity.GID !== entityFocus.GID) {
			entityFocus.onFocusEnd();
			EntityManager.setFocusEntity(null);

			closestEntity.onFocus();
			EntityManager.setFocusEntity(closestEntity);
		} else if (!entityFocus) {
			closestEntity.onFocus();
			EntityManager.setFocusEntity(closestEntity);
		}
	}

	if (Session.AutoTargeting && Session.Playing) {
		startAutoTarget();
	}
}

/**
 * Starting automatic targeting cycle
 */
function startAutoTarget() {
	autoTargetTimer = window.setTimeout(autoTarget, C_AUTOTARGET_DELAY);
}

/**
 * Stopping automatic targeting cycle
 * Currently unused, preserved for future development
 */
function _stopAutoTarget() {
	window.clearTimeout(autoTargetTimer);
}

/**
 * Stop event propagation
 */
function stopPropagation(event) {
	if (event && typeof event.preventDefault === 'function') {
		event.preventDefault();
	}
	event.stopImmediatePropagation();
	return false;
}

/**
 * Auto follow logic
 */
function onAutoFollow() {
	const root = MobileUI.getRoot();

	if (Session.autoFollow) {
		const player = Session.Entity;
		const target = Session.autoFollowTarget;

		const dx = Math.abs(player.position[0] - target.position[0]);
		const dy = Math.abs(player.position[1] - target.position[1]);

		if (dx > 1 || dy > 1) {
			const dest = [0, 0];

			if (checkFreeCell(Math.round(target.position[0]), Math.round(target.position[1]), 1, dest)) {
				let pkt;
				if (PACKETVER.value >= 20180307) {
					pkt = new PACKET.CZ.REQUEST_MOVE2();
				} else {
					pkt = new PACKET.CZ.REQUEST_MOVE();
				}
				pkt.dest = dest;
				Network.sendPacket(pkt);
			}
		}

		Events.setTimeout(onAutoFollow, 500);
	} else {
		root.querySelector('#toggleAutoFollowButton').classList.remove('active');
	}
}

/**
 * Picks up the nearest item - MicromeX
 */
function pickUpItem() {
	const player = Session.Entity;

	if (!player) {
		return;
	}

	const closestItem = EntityManager.getClosestEntity(player, Session.Entity.constructor.TYPE_ITEM);

	if (!closestItem) {
		return;
	}

	let dx = Math.abs(player.position[0] - closestItem.position[0]);
	let dy = Math.abs(player.position[1] - closestItem.position[1]);
	if (dx < 0) {
		dx = -dx;
	}
	if (dy < 0) {
		dy = -dy;
	}

	if ((dx < dy ? dy : dx) > 2) {
		const dest = [0, 0];

		if (checkFreeCell(Math.round(closestItem.position[0]), Math.round(closestItem.position[1]), 1, dest)) {
			let pkt;
			if (PACKETVER.value >= 20180307) {
				pkt = new PACKET.CZ.REQUEST_MOVE2();
			} else {
				pkt = new PACKET.CZ.REQUEST_MOVE();
			}
			pkt.dest = dest;
			Network.sendPacket(pkt);
		}
	}

	let pickUpPacket;

	if (PACKETVER.value >= 20180307) {
		pickUpPacket = new PACKET.CZ.ITEM_PICKUP2();
	} else {
		pickUpPacket = new PACKET.CZ.ITEM_PICKUP();
	}

	pickUpPacket.ITAID = closestItem.GID;

	Network.sendPacket(pickUpPacket);
}

/**
 * Joystick handling for both mouse and touch input - MicromeX
 */
function setupJoystick() {
	const root = MobileUI.getRoot();
	_joystickBase = root.querySelector('#joystickBase');
	_joystickThumb = root.querySelector('#joystickThumb');

	maxDistance = _joystickBase.offsetWidth / 2;

	_joystickThumb.addEventListener('mousedown', startDrag);
	_joystickThumb.addEventListener('touchstart', startDrag);
}

function startDrag(event) {
	event.preventDefault();

	const touch = event.touches ? event.touches[0] : event;

	const rect = _joystickBase.getBoundingClientRect();
	centerX = rect.left + rect.width / 2;
	centerY = rect.top + rect.height / 2;

	document.addEventListener('mousemove', moveJoystick);
	document.addEventListener('mouseup', stopDrag);
	document.addEventListener('touchmove', moveJoystick);
	document.addEventListener('touchend', stopDrag);

	moveJoystick(touch);
	startMovement();
}

function moveJoystick(event) {
	const deadZone = 15;

	const touch = event.touches ? event.touches[0] : event;

	const deltaX = touch.clientX - centerX;
	const deltaY = touch.clientY - centerY;

	const distance = Math.min(Math.sqrt(deltaX ** 2 + deltaY ** 2), maxDistance);
	const angle = Math.atan2(deltaY, deltaX);

	const offsetX = Math.cos(angle) * distance;
	const offsetY = Math.sin(angle) * distance;

	_joystickThumb.style.transform = `translate(${offsetX}px, ${offsetY}px)`;

	if (distance < deadZone) {
		normalizedX = 0;
		normalizedY = 0;
		return;
	}

	normalizedX = offsetX / maxDistance;
	normalizedY = -offsetY / maxDistance;
}

function stopDrag() {
	_joystickThumb.style.transform = 'translate(0, 0)';
	normalizedX = 0;
	normalizedY = 0;

	stopMovement();

	document.removeEventListener('mousemove', moveJoystick);
	document.removeEventListener('mouseup', stopDrag);
	document.removeEventListener('touchmove', moveJoystick);
	document.removeEventListener('touchend', stopDrag);
}

function startMovement() {
	const tileSize = 3;

	if (movementTimer) {
		clearInterval(movementTimer);
	}

	const executeMove = () => {
		if (normalizedX !== 0 || normalizedY !== 0) {
			moveCharacter(normalizedX, normalizedY, tileSize);
		}
	};

	executeMove();

	movementTimer = setInterval(executeMove, 100);
}

function stopMovement() {
	if (movementTimer) {
		clearInterval(movementTimer);
		movementTimer = null;
	}
}

/**
 * Moves the character to a new tile and waits for the movement to complete.
 * @param {number} x - Normalized x-axis input (-1 to 1)
 * @param {number} y - Normalized y-axis input (-1 to 1)
 * @param {number} tileSize - The size of each tile in the game world
 */
function moveCharacter(x, y, tileSize) {
	const player = Session.Entity;

	if (!player) {
		return;
	}

	direction[0] = x;
	direction[1] = y;

	mat2.identity(rotate);
	mat2.rotate(rotate, rotate, ((-Camera.direction * 45) / 180) * Math.PI);

	vec2.transformMat2(direction, direction, rotate);

	const newPos = [
		Math.round(player.position[0] + direction[0] * tileSize),
		Math.round(player.position[1] + direction[1] * tileSize)
	];

	const dest = [0, 0];

	if (checkFreeCell(newPos[0], newPos[1], 5, dest)) {
		if (targetPos[0] !== dest[0] || targetPos[1] !== dest[1]) {
			targetPos[0] = dest[0];
			targetPos[1] = dest[1];

			let movePacket;
			if (PACKETVER.value >= 20180307) {
				movePacket = new PACKET.CZ.REQUEST_MOVE2();
			} else {
				movePacket = new PACKET.CZ.REQUEST_MOVE();
			}

			movePacket.dest[0] = dest[0];
			movePacket.dest[1] = dest[1];

			Network.sendPacket(movePacket);
		}
	}
}

/**
 * Search free cells around a position
 *
 * @param {number} x
 * @param {number} y
 * @param {number} range
 * @param {array} out
 */
function checkFreeCell(x, y, range, out) {
	let _x, _y, r;
	const d_x = Session.Entity.position[0] < x ? -1 : 1;
	const d_y = Session.Entity.position[1] < y ? -1 : 1;

	for (r = 0; r <= range; ++r) {
		for (_x = -r; _x <= r; ++_x) {
			for (_y = -r; _y <= r; ++_y) {
				if (isFreeCell(x + _x * d_x, y + _y * d_y)) {
					out[0] = x + _x * d_x;
					out[1] = y + _y * d_y;
					return true;
				}
			}
		}
	}

	return false;
}

/**
 * Does a cell is free (walkable, and no entity on)
 *
 * @param {number} x
 * @param {number} y
 * @param {returns} is free
 */
function isFreeCell(x, y) {
	if (!(Altitude.getCellType(x, y) & Altitude.TYPE.WALKABLE)) {
		return false;
	}

	let free = true;

	EntityManager.forEach(entity => {
		if (
			entity.objecttype !== entity.constructor.TYPE_EFFECT &&
			entity.objecttype !== entity.constructor.TYPE_UNIT &&
			entity.objecttype !== entity.constructor.TYPE_TRAP &&
			Math.round(entity.position[0]) === x &&
			Math.round(entity.position[1]) === y
		) {
			free = false;
			return false;
		}

		return true;
	});

	return free;
}

/**
 * Keep the HUD that is already visible when touch controls are enabled in place.
 */
function markExistingMobileHud() {
	requestAnimationFrame(() => {
		if (!document.body.classList.contains('mobile-ui-enabled')) {
			return;
		}

		for (const component of Object.values(UIManager.components)) {
			if (component === MobileUI || !component._host || !component._host.isConnected) {
				continue;
			}

			const style = window.getComputedStyle(component._host);
			if (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0') {
				component.__mobileHud = true;
			}
		}
	});
}

/**
 * Apply preferences once append to body
 */
MobileUI.onAppend = function onAppend() {
	renderMobileShortcutButtons();
	if (Session.isTouchDevice) {
		this._host.style.display = 'block';
		document.body.classList.add('mobile-ui-enabled');
		setMobileComponentStyles(true);
		markExistingMobileHud();
	} else {
		this._host.style.display = 'none';
		document.body.classList.remove('mobile-ui-enabled');
		setMobileComponentStyles(false);
	}

	this._host.style.position = 'fixed';
	this._host.style.top = '0px';
	this._host.style.left = '0px';
	this._host.style.zIndex = '1000';
	// The fixed host and dynamic viewport height keep controls aligned on rotation.
};

/**
 * Process shortcut
 *
 * @param {object} key
 */
MobileUI.onShortCut = function onShortCut(key) {
	switch (key.cmd) {
		case 'SHOW':
			Session.isTouchDevice = true;
			this.show();
			break;
		case 'TOGGLE':
			toggleButtons();
			break;
		case 'TG':
			toggleTouchTargeting();
			break;
		case 'AT':
			toggleAutoTargeting();
			break;
		case 'ATK':
			attackTargeted();
			break;
	}
};

/**
 * Removes MobileUI
 */
MobileUI.onRemove = function onRemove() {
	document.body.classList.remove('mobile-ui-enabled');
	document.body.classList.remove('mobile-chat-open');
	setMobileComponentStyles(false);
	setMobileChatButtonState(false);
	if (ChatBox._host) {
		ChatBox._host.style.display = '';
	}
	for (const component of Object.values(UIManager.components)) {
		component.__mobileHud = false;
	}

	_preferences.y = 0;
	_preferences.x = 0;
	_preferences.zIndex = 1000;
	_preferences.width = Renderer.width;
	_preferences.height = Renderer.height;
	_preferences.save();

	if (Session.AutoTargeting) {
		toggleAutoTargeting();
	}
};

/**
 * Shows MobileUI
 */
MobileUI.show = function show() {
	this._host.style.display = 'block';
	this._host.style.position = 'fixed';
	document.body.classList.add('mobile-ui-enabled');
	setMobileComponentStyles(true);
	markExistingMobileHud();
};

/**
 * Create component and export it
 */
export default UIManager.addComponent(MobileUI);
