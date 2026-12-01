/**
 * UI/Components/AutoCombat/AutoCombat.js
 *
 * Full-featured AutoHunt & AutoSkills system:
 * - 470x308 Panels using official GRF assets and textures
 * - Attack Skills (Page 1 & 2) and Buff Skills (Page 3)
 * - HTML5 Drag & Drop from SkillList window directly onto slots
 * - Hotkey (F1-F9) and direct skill casting with range, SP, cooldown and delay handling
 * - Configurable skill intervals for attack and support rotations
 * - Potion drag-and-drop with ITID persistence and strict HP vs SP vs Hybrid separation
 * - Selectable map monsters and independent automation toggles
 * - Auto Buff Items based on active status timers and Looting
 */

import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import DB from 'DB/DBManager.js';
import ItemType from 'DB/Items/ItemType.js';
import Session from 'Engine/SessionStorage.js';
import Network from 'Network/NetworkManager.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PACKET from 'Network/PacketStructure.js';
import Entity from 'Renderer/Entity/Entity.js';
import EntityManager from 'Renderer/EntityManager.js';
import MapRenderer from 'Renderer/MapRenderer.js';
import Renderer from 'Renderer/Renderer.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import ShortCut from 'UI/Components/ShortCut/ShortCut.js';
import SkillWindow from 'UI/Components/SkillList/SkillList.js';
import SkillInfo from 'DB/Skills/SkillInfo.js';
import StatusIcons from 'UI/Components/StatusIcons/StatusIcons.js';
import SkillTargetSelection from 'UI/Components/SkillTargetSelection/SkillTargetSelection.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import htmlText from './AutoCombat.html?raw';
import cssText from './AutoCombat.css?raw';
import ItemTable from '../../../DB/Items/ItemTable.js';

const component = new GUIComponent('AutoCombat', cssText);
component.render = () => htmlText;

function fitAutoCombatWindow() {
	const host = component._host;
	if (!host) return;

	const viewportWidth = window.visualViewport?.width || window.innerWidth;
	const viewportHeight = window.visualViewport?.height || window.innerHeight;
	const width = host.offsetWidth || 470;
	const height = host.offsetHeight || 361;
	const isMobile =
		Session.isTouchDevice ||
		document.body.classList.contains('mobile-ui-enabled') ||
		window.matchMedia('(pointer: coarse)').matches;
	const maxScale = isMobile ? 0.62 : 1;
	const scale = Math.min(maxScale, (viewportWidth - 16) / width, (viewportHeight - 16) / height);
	const safeScale = Math.max(0.1, scale);

	host.style.transformOrigin = 'top left';
	host.style.transform = safeScale < 1 ? `scale(${safeScale})` : '';
	const maxLeft = Math.max(0, viewportWidth - width * safeScale);
	const maxTop = Math.max(0, viewportHeight - height * safeScale);
	const left = Number.parseFloat(host.style.left);
	const top = Number.parseFloat(host.style.top);
	host.style.left = `${Math.max(0, Math.min(Number.isFinite(left) ? left : preferences.x, maxLeft))}px`;
	host.style.top = `${Math.max(0, Math.min(Number.isFinite(top) ? top : preferences.y, maxTop))}px`;
}

function setupAutoCombatDrag(titlebar) {
	const host = component._host;
	if (!host || !titlebar) return;

	let dragState = null;

	titlebar.addEventListener('pointerdown', event => {
		if (event.pointerType === 'mouse' && event.button !== 0) return;
		if (event.target.closest('button')) return;

		event.preventDefault();
		event.stopPropagation();

		const bounds = host.getBoundingClientRect();
		const scale = bounds.width / (host.offsetWidth || bounds.width) || 1;
		const left = Number.parseFloat(host.style.left);
		const top = Number.parseFloat(host.style.top);
		dragState = {
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			left: Number.isFinite(left) ? left : 0,
			top: Number.isFinite(top) ? top : 0,
			scale
		};
		titlebar.setPointerCapture(event.pointerId);
	});

	titlebar.addEventListener('pointermove', event => {
		if (!dragState || event.pointerId !== dragState.pointerId) return;
		event.preventDefault();

		const viewportWidth = window.visualViewport?.width || window.innerWidth;
		const viewportHeight = window.visualViewport?.height || window.innerHeight;
		const width = host.offsetWidth || 470;
		const height = host.offsetHeight || 361;
		const maxLeft = Math.max(0, viewportWidth - width * dragState.scale);
		const maxTop = Math.max(0, viewportHeight - height * dragState.scale);
		const left = dragState.left + (event.clientX - dragState.startX) / dragState.scale;
		const top = dragState.top + (event.clientY - dragState.startY) / dragState.scale;

		host.style.left = `${Math.max(0, Math.min(left, maxLeft))}px`;
		host.style.top = `${Math.max(0, Math.min(top, maxTop))}px`;
	});

	const endDrag = event => {
		if (!dragState || event.pointerId !== dragState.pointerId) return;
		dragState = null;
		const left = Number.parseFloat(host.style.left);
		const top = Number.parseFloat(host.style.top);
		if (Number.isFinite(left)) preferences.x = left;
		if (Number.isFinite(top)) preferences.y = top;
		preferences.save();
	};

	titlebar.addEventListener('pointerup', endDrag);
	titlebar.addEventListener('pointercancel', endDrag);
}

function onAutoCombatViewportResize() {
	if (component._host?.style.display !== 'none') fitAutoCombatWindow();
}

function isGameplayReady() {
	return Session.Playing && Session.Entity && !MapRenderer.loading && !!Renderer.canvas.parentNode;
}

const defaults = {
	enabled: false,
	attack: true,
	autoSkill: true,
	skillMovement: true,
	autoPotion: true,
	autoBuffItem: true,
	loot: true,

	monsters: [],      // array of string mob IDs

	// 3 Pages of Skills (8 slots each)
	skillsPage1: Array.from({ length: 8 }, () => ({
		type: 'none',
		key: 0,
		skillId: 0,
		level: 1,
		interval: 5
	})),
	skillsPage2: Array.from({ length: 8 }, () => ({
		type: 'none',
		key: 0,
		skillId: 0,
		level: 1,
		interval: 5
	})),
	skillsBuff: Array.from({ length: 8 }, () => ({
		type: 'none',
		key: 0,
		skillId: 0,
		level: 1,
		interval: 60
	})),
	skillTimerModeVersion: 0,

	// Potions (stored by ITID!)
	hpItem1: 0,
	hpItem1Enabled: true,
	hpPercent1: 70,
	hpItem2: 0,
	hpItem2Enabled: true,
	hpPercent2: 35,
	spItem1: 0,
	spItem1Enabled: true,
	spPercent1: 40,
	spItem2: 0,
	spItem2Enabled: true,
	spPercent2: 15,
	returnItemId: 0,

	// 8 Buff Items (stored by ITID)
	buffItems: Array.from({ length: 8 }, () => ({ itemId: 0, interval: 60, autoDuration: false })),

	// Low SP normal attack
	lowSpNormalAttack: false,
	lowSpPercent: 15,

	// Looting & Weight
	maxWeightPercent: 85,
	returnOnWeight: false,
	lootEquip: false,
	lootCards: false,
	lootEtc: true,
	lootFilterVersion: 0,

	skillInterval: 250,
	x: 120,
	y: 120,
	show: false
};

const preferences = Preferences.get('AutoCombat', defaults, 1.0);

// Hybrid Items (HP + SP)
const HYBRID_ITEM_IDS = new Set([518, 526, 607, 608, 574, 12028]);
// Pure SP Items
const PURE_SP_IDS = new Set([505, 510, 514, 536, 578]);
const LOOT_EQUIPMENT_TYPES = new Set([
	ItemType.WEAPON,
	ItemType.ARMOR,
	ItemType.SHADOWGEAR,
	ItemType.PETARMOR,
	ItemType.AMMO
]);
const LOOT_CARD_ID_RANGES = [
	[4000, 4999],
	[400000, 499999]
];
// Classic equipment rows can have no type and ClassNum 0, so use their item-ID ranges too.
const LOOT_EQUIPMENT_ID_RANGES = [
	[1100, 1999],
	[2100, 2999],
	[13000, 13499],
	[18100, 18499],
	[20000, 21999]
];
const LOOT_CARD_NAME_PATTERN =
	/(?:^|[\s_])(?:card|cards|carte|cartes|karte|karten)$|^(?:carta|carte|karte)(?:[\s_]|$)|_card(?:_|$)/i;
const LOOT_NON_EQUIPMENT_TYPES = new Set([
	ItemType.HEALING,
	ItemType.USABLE,
	ItemType.ETC,
	ItemType.PETEGG,
	ItemType.DELAYCONSUME,
	ItemType.CASH
]);
const LOOT_EQUIPMENT_NAME_PATTERN =
	/\b(?:sword|dagger|knife|bow|axe|mace|spear|staff|rod|whip|katar|gun|rifle|shotgun|grenade|shuriken|knuckle|claw|instrument|book|armor|armour|shield|helmet|helm|hat|cap|shoes|shoe|boots|sandal|slipper|cloak|garment|robe|coat|shirt|mail|plate|suit|uniform|glove|ring|necklace|earring|bracelet|accessory|manteau|muffler|ribbon|sakkat|circlet|crown|tiara|band|mask|hood|leggings|mantle|pauldron|brooch|clip|rosary|belt|pendant|amulet|buckle|medal|badge|scarf|wings|veil|spada|pugnale|arco|ascia|mazza|lancia|bastone|scudo|elmo|cappello|scarpe|stivali|mantello|veste|armatura|anello|collana|orecchini|guanti)\b/;
const STATUS_KEYWORD_GROUPS = [
	['str', 'strength', 'forza'],
	['agi', 'agility', 'agilita'],
	['vit', 'vitality', 'vitalita'],
	['int', 'intelligence', 'intelligenza'],
	['dex', 'dexterity', 'destrezza'],
	['luk', 'luck', 'fortuna'],
	['aspd', 'attack speed', 'velocita'],
	['atk', 'attack', 'attacco'],
	['matk', 'magic attack', 'attacco magico'],
	['def', 'defense', 'defence', 'difesa'],
	['mdef', 'magic defense', 'magic defence'],
	['flee', 'evasion', 'evasione'],
	['hit', 'accuracy', 'precisione'],
	['critical', 'critico', 'crit']
];
const STATUS_STOP_WORDS = new Set([
	'and', 'the', 'for', 'with', 'you', 'your', 'from', 'this', 'that', 'item', 'potion', 'scroll',
	'increase', 'increases', 'increased', 'boost', 'boosts', 'raise', 'raises', 'enhance', 'enhances',
	'minute', 'minutes', 'second', 'seconds', 'min', 'sec', 'per', 'della', 'delle', 'dell', 'una',
	'un', 'che', 'aumenta', 'aumentare', 'incrementa', 'migliora'
]);

let timer = null;
let currentSkillPage = 1;
let currentTab = 'default';

let lastAction = 0;
let lastAttackAction = 0;
let lastSkillAction = 0;
let lastWander = 0;
let targetGID = 0;
let nextAttackSkillSlot = 0;
let nextBuffSkillSlot = 0;

const buffItemLastUsed = new Map();
const skillSlotLastUsed = new Map();
const buffItemDurationCache = new Map();
const observedBuffItemDurations = new Map();
const pendingBuffItemEffects = new Map();
const lastInventoryCounts = new Map();
const unavailableSkillSlots = new Map();
let previousStatusTimers = new Map();
let pendingSkillAttempt = null;
let skillFailureRecovery = false;
let skillRotationOverrideUntil = 0;
const SKILL_FAILURE_SKIP_MS = 30000;
const SKILL_FAILURE_WINDOW_MS = 5000;
const SKILL_STUCK_TIMEOUT_MS = 10000;
const SKILL_MOVE_STALL_TIMEOUT_MS = 2500;
const SKILL_STUCK_SKIP_MS = 5000;
const SKILL_ROTATION_OVERRIDE_MS = 10000;
const SKILL_FAILURE_HOOK_MARKER = '__autoCombatSkillFailureHook';
const AUTO_COMBAT_SLOT_DRAG_MIME = 'application/x-autocombat-slot';

const unreachableTargets = new Map();
let trackedTargetGID = 0;
let trackedPlayerPosition = null;
let targetStuckSince = 0;
const TARGET_STUCK_TIMEOUT = 2500;
const UNREACHABLE_TARGET_COOLDOWN = 6000;

let pendingPickupGID = 0;
let pendingPickupAt = 0;
const PICKUP_CONFIRM_TIMEOUT = 900;
const ignoredPickupGIDs = new Set();
const pickupFailures = new Map();
const MAX_PICKUP_ATTEMPTS = 2;
let lastReturnAttemptAt = 0;
const groundItemIdCache = new Map();

// -------------------------------------------------------------
// HELPER: GRF ASSETS
// -------------------------------------------------------------
function setGrfBackground(el, relativePath) {
	if (!el || !relativePath) return;
	// Ensure the element has a fixed size and doesn't expand beyond its parent
	el.style.backgroundSize = 'cover';
	el.style.backgroundPosition = 'center';
	el.style.backgroundRepeat = 'no-repeat';
	Client.loadFile(`${DB.INTERFACE_PATH}${relativePath}`, url => {
		el.style.backgroundImage = `url(${url})`;
	});
}

function getSkillInventorySignature() {
	return (Inventory.getUI()?.list || [])
		.map(item => `${Number(item?.ITID) || 0}:${Number(item?.count) || 0}`)
		.filter(item => !item.startsWith('0:'))
		.sort()
		.join('|');
}

function onAutoSkillFailure() {
	const attempt = pendingSkillAttempt;
	pendingSkillAttempt = null;
	const attemptAt = attempt?.hadMoveAction ? attempt.lastProgressAt : attempt?.at;
	if (!attempt || Date.now() - attemptAt > SKILL_FAILURE_WINDOW_MS) return;

	skillFailureRecovery = true;
	unavailableSkillSlots.set(attempt.slotKey, {
		skillId: attempt.skillId,
		inventorySignature: getSkillInventorySignature(),
		expiresAt: Date.now() + SKILL_FAILURE_SKIP_MS
	});
}

function installSkillFailureMonitor() {
	const originalAddText = ChatBox.addText;
	if (typeof originalAddText !== 'function') {
		throw new Error('AutoCombat cannot monitor skill failures: ChatBox.addText is unavailable.');
	}
	if (originalAddText[SKILL_FAILURE_HOOK_MARKER]) return;

	const monitoredAddText = function monitoredAddText(text, colorType, filterType, color, override) {
		if (filterType === ChatBox.FILTER.SKILL_FAIL) onAutoSkillFailure();
		return originalAddText.call(this, text, colorType, filterType, color, override);
	};
	monitoredAddText[SKILL_FAILURE_HOOK_MARKER] = true;
	ChatBox.addText = monitoredAddText;
}

// -------------------------------------------------------------
// COMPONENT INITIALIZATION
// -------------------------------------------------------------
component.init = function init() {
	const root = this.getRoot();
	installSkillFailureMonitor();

	// Window Controls
	root.querySelector('.autocombat-close').addEventListener('click', () => close());
	setupAutoCombatDrag(root.querySelector('.autocombat-titlebar'));
	window.addEventListener('resize', onAutoCombatViewportResize);
	window.visualViewport?.addEventListener('resize', onAutoCombatViewportResize);

	// Tab switching
	root.querySelectorAll('.ah-tab-btn').forEach(btn => {
		btn.addEventListener('click', () => {
			root.querySelectorAll('.ah-tab-btn').forEach(b => b.classList.remove('active'));
			root.querySelectorAll('.ah-panel').forEach(p => p.classList.remove('active'));
			btn.classList.add('active');
			const tabName = btn.getAttribute('data-tab');
			currentTab = tabName;
			const targetPanel = root.querySelector(`#ah-panel-${tabName}`);
			if (targetPanel) targetPanel.classList.add('active');

			if (tabName === 'monster') refreshMonsters(root);
			if (tabName === 'potion') refreshItems(root);
			if (tabName === 'skill') renderSkillSlots(root);
			if (tabName === 'item') renderItemBuffSlots(root);
		});
	});

	// Subpage buttons inside Skills panel
	root.querySelectorAll('.ah-subpage-btn').forEach(btn => {
		btn.addEventListener('click', () => {
			root.querySelectorAll('.ah-subpage-btn').forEach(b => b.classList.remove('active'));
			btn.classList.add('active');
			currentSkillPage = Number(btn.getAttribute('data-page')) || 1;

			const panelSkill = root.querySelector('#ah-panel-skill');
			const bgPath = currentSkillPage === 3
				? 'autohunt/setting_skill/bg_skill_buff_autohunt.bmp'
				: (currentSkillPage === 2
					? 'autohunt/setting_skill/bg_skill_attack2_autohunt.bmp'
					: 'autohunt/setting_skill/bg_skill_autohunt.bmp');
			setGrfBackground(panelSkill, bgPath);

			renderSkillSlots(root);
		});
	});

	// General combat controls monster targeting; its sub-options and other features stay independent.
	if (preferences.lootFilterVersion < 1) {
		if (preferences.lootEquip && preferences.lootCards && preferences.lootEtc) {
			preferences.lootEquip = false;
			preferences.lootCards = false;
			preferences.lootEtc = true;
		}
		preferences.lootFilterVersion = 1;
		preferences.save();
	}
	if (preferences.skillTimerModeVersion < 3) {
		['skillsPage1', 'skillsPage2', 'skillsBuff'].forEach(key => {
			if (Array.isArray(preferences[key])) {
				preferences[key] = preferences[key].map(slot => {
					const migrated = { ...(slot || {}) };
					const defaultInterval = key === 'skillsBuff' ? 60 : 5;
					const interval = Number(migrated.interval);
					if (migrated.autoCooldown === true || !Number.isFinite(interval) || interval < 1) {
						migrated.interval = defaultInterval;
					} else {
						migrated.interval = Math.min(3600, Math.max(1, Math.round(interval)));
					}
					delete migrated.autoCooldown;
					return migrated;
				});
			}
		});
		preferences.skillTimerModeVersion = 3;
		preferences.save();
	}

	setupCheckbox(root, '.opt-master', 'enabled');
	setupCheckbox(root, '.opt-attack', 'attack');
	setupCheckbox(root, '.opt-skill', 'autoSkill');
	setupCheckbox(root, '.opt-skill-movement', 'skillMovement');
	setupCheckbox(root, '.opt-potion', 'autoPotion');
	setupCheckbox(root, '.opt-buff-item', 'autoBuffItem');
	setupCheckbox(root, '.opt-loot', 'loot');
	setupCheckbox(root, '.opt-lowsp-normal', 'lowSpNormalAttack');
	setupCheckbox(root, '.opt-return-weight', 'returnOnWeight');
	setupCheckbox(root, '.opt-loot-equip', 'lootEquip');
	setupCheckbox(root, '.opt-loot-cards', 'lootCards');
	setupCheckbox(root, '.opt-loot-etc', 'lootEtc');

	// Sliders
	setupSlider(root, '.ah-range-lowsp', '.ah-val-lowsp', 'lowSpPercent');
	setupSlider(root, '.ah-range-hp1', null, 'hpPercent1');
	setupSlider(root, '.ah-range-hp2', null, 'hpPercent2');
	setupSlider(root, '.ah-range-sp1', null, 'spPercent1');
	setupSlider(root, '.ah-range-sp2', null, 'spPercent2');
	setupSlider(root, '.ah-range-maxweight', '.ah-val-maxweight', 'maxWeightPercent');
	setupPotionSliderVisuals(root);
	setupPotionStepButtons(root);
	setupPotionToggle(root, 'hpItem1Enabled');
	setupPotionToggle(root, 'hpItem2Enabled');
	setupPotionToggle(root, 'spItem1Enabled');
	setupPotionToggle(root, 'spItem2Enabled');

	root.querySelector('.ah-btn-select-all')?.addEventListener('click', () => toggleAllMonsters(root));

	// Setup potion slot drag-drop for all 4 slots
	setupPotionSlotDrop(root, 'hpItem1');
	setupPotionSlotDrop(root, 'hpItem2');
	setupPotionSlotDrop(root, 'spItem1');
	setupPotionSlotDrop(root, 'spItem2');
	setupReturnItemDrop(root);
	setupBuffItemSlotDrop(root);

	renderSkillSlots(root);
	renderItemBuffSlots(root);
};

component.onAppend = function onAppend() {
	const root = this.getRoot();
	this._host.style.left = `${preferences.x}px`;
	this._host.style.top = `${preferences.y}px`;
	this._host.style.display = preferences.show ? '' : 'none';
	if (preferences.show) fitAutoCombatWindow();

	// Apply GRF Backgrounds on panels
	setGrfBackground(root.querySelector('#ah-panel-default'), 'autohunt/setting_default/bg_default_autohunt.bmp');
	setGrfBackground(root.querySelector('#ah-panel-monster'), 'autohunt/setting_monster/bg_monster_autohunt.bmp');
	setGrfBackground(root.querySelector('#ah-panel-skill'), 'autohunt/setting_skill/bg_skill_autohunt.bmp');
	setGrfBackground(root.querySelector('#ah-panel-potion'), 'autohunt/setting_potion/bg_potion1_autohunt.bmp');
	setGrfBackground(root.querySelector('#ah-panel-looting'), 'autohunt/setting_looting/bg_looting_autohunt.bmp');
	setGrfBackground(root.querySelector('#ah-panel-item'), 'autohunt/setting_item/bg_item_autohunt.bmp');
	root.querySelectorAll('.ah-potion-slot-icon-bg').forEach(icon => {
		setGrfBackground(icon, 'autohunt/itemslot_autohunt.bmp');
	});

	if (isGameplayReady()) addIcon();
	else removeIcon();
	refreshMonsters(root);
	refreshItems(root);
	start();
};

component.onRemove = function onRemove() {
	removeIcon();
	stop();
};

function setupCheckbox(root, selector, prefKey, onChange) {
	const el = root.querySelector(selector);
	if (!el) return;

	const updateView = () => {
		const checked = !!preferences[prefKey];
		const iconPath = checked ? 'autohunt/checkbox_on_autohunt.bmp' : 'autohunt/checkbox_off_autohunt.bmp';
		setGrfBackground(el, iconPath);
	};
	updateView();

	el.parentElement.addEventListener('click', e => {
		e.preventDefault();
		preferences[prefKey] = !preferences[prefKey];
		preferences.save();
		updateView();
		if (onChange) onChange(preferences[prefKey]);
	});
}

function recordSkillAttempt(slotKey, skillId, previousMoveAction) {
	const at = lastSkillAction;
	const queuedMoveAction = Session.moveAction !== previousMoveAction ? Session.moveAction : null;
	const groundSkill = !!(
		SkillWindow.getUI()?.getSkillById?.(skillId)?.type & SkillTargetSelection.TYPE.PLACE
	);
	if (groundSkill || Date.now() < skillRotationOverrideUntil) {
		skillRotationOverrideUntil = at + SKILL_ROTATION_OVERRIDE_MS;
	}
	skillSlotLastUsed.set(slotKey, at);
	pendingSkillAttempt = {
		slotKey,
		skillId,
		at,
		moveAction: queuedMoveAction,
		hadMoveAction: !!queuedMoveAction,
		moveActionWasPending: !!queuedMoveAction,
		lastProgressAt: at,
		playerPosition: Session.Entity?.position
			? { x: Session.Entity.position[0], y: Session.Entity.position[1] }
			: null
	};
	skillFailureRecovery = false;
}

function isPendingSkillMoveAction() {
	return !!pendingSkillAttempt?.moveAction && Session.moveAction === pendingSkillAttempt.moveAction;
}

function canContinueSkillRotation() {
	return !isPlayerCasting() || skillFailureRecovery || Date.now() < skillRotationOverrideUntil;
}

function recoverStalledSkillAttempt() {
	const attempt = pendingSkillAttempt;
	if (!attempt) return;

	const now = Date.now();
	const queuedMove = isPendingSkillMoveAction();
	if (attempt.moveActionWasPending && !queuedMove) {
		attempt.moveActionWasPending = false;
		attempt.at = now;
		attempt.lastProgressAt = now;
	}
	if (
		queuedMove &&
		Session.Entity?.position &&
		attempt.playerPosition &&
		Math.hypot(
			Session.Entity.position[0] - attempt.playerPosition.x,
			Session.Entity.position[1] - attempt.playerPosition.y
		) >= 1
	) {
		attempt.playerPosition = { x: Session.Entity.position[0], y: Session.Entity.position[1] };
		attempt.lastProgressAt = now;
	}

	const timeout = queuedMove ? SKILL_MOVE_STALL_TIMEOUT_MS : SKILL_STUCK_TIMEOUT_MS;
	if (now - (queuedMove ? attempt.lastProgressAt : attempt.at) < timeout) return;
	pendingSkillAttempt = null;
	if (!queuedMove && !isPlayerCasting()) return;

	if (queuedMove) Session.moveAction = null;
	unavailableSkillSlots.set(attempt.slotKey, {
		skillId: attempt.skillId,
		inventorySignature: getSkillInventorySignature(),
		expiresAt: now + SKILL_STUCK_SKIP_MS
	});
	skillFailureRecovery = true;
}

function setupSlider(root, inputSelector, outputSelector, prefKey) {
	const input = root.querySelector(inputSelector);
	const output = outputSelector ? root.querySelector(outputSelector) : null;
	if (!input) return;

	input.value = preferences[prefKey];
	if (output) output.textContent = preferences[prefKey];

	input.addEventListener('input', () => {
		if (output) output.textContent = input.value;
		preferences[prefKey] = Number(input.value);
		preferences.save();
	});
}

// -------------------------------------------------------------
// SKILL SLOTS RENDERING (3 Pages) & DRAG & DROP
// -------------------------------------------------------------
function getSkillPageKey() {
	if (currentSkillPage === 3) return 'skillsBuff';
	if (currentSkillPage === 2) return 'skillsPage2';
	return 'skillsPage1';
}

function getAutoCombatSlotDrag(event) {
	if (!event.dataTransfer) return null;
	try {
		const serialized =
			event.dataTransfer.getData(AUTO_COMBAT_SLOT_DRAG_MIME) ||
			event.dataTransfer.getData('text/plain') ||
			event.dataTransfer.getData('Text');
		const dragData = serialized ? JSON.parse(serialized) : null;
		return dragData?.autoCombatSlot === true ? dragData : null;
	} catch (_error) {
		return null;
	}
}

function hasAutoCombatSlotDrag(event) {
	const types = event.dataTransfer?.types;
	return Boolean(types && Array.from(types).includes(AUTO_COMBAT_SLOT_DRAG_MIME));
}

function setAutoCombatSlotDrag(event, dragData) {
	if (!event.dataTransfer) return;
	const serialized = JSON.stringify({ autoCombatSlot: true, ...dragData });
	event.dataTransfer.effectAllowed = 'move';
	event.dataTransfer.setData(AUTO_COMBAT_SLOT_DRAG_MIME, serialized);
	event.dataTransfer.setData('text/plain', serialized);
}

function stopGameMousePropagation(element) {
	['mousedown', 'mouseup', 'touchstart', 'touchend'].forEach(type => {
		element.addEventListener(type, event => event.stopPropagation());
	});
}

function createEmptySkillSlot(pageKey) {
	return {
		type: 'none',
		key: 0,
		skillId: 0,
		level: 1,
		interval: pageKey === 'skillsBuff' ? 60 : 5
	};
}

function clearSkillSlot(pageKey, index, root) {
	const slots = preferences[pageKey];
	if (!Array.isArray(slots) || !slots[index]) return;

	slots[index] = { ...slots[index], type: 'none', key: 0, skillId: 0, level: 1 };
	preferences.save();
	renderSkillSlots(root);
}

function moveSkillSlot(sourcePageKey, sourceIndex, targetPageKey, targetIndex, root) {
	const validPages = ['skillsPage1', 'skillsPage2', 'skillsBuff'];
	if (!validPages.includes(sourcePageKey) || !validPages.includes(targetPageKey)) return;

	const sourceSlots = preferences[sourcePageKey];
	const targetSlots = preferences[targetPageKey];
	if (
		!Array.isArray(sourceSlots) ||
		!Array.isArray(targetSlots) ||
		!Number.isInteger(sourceIndex) ||
		!Number.isInteger(targetIndex) ||
		!sourceSlots[sourceIndex] ||
		!targetSlots[targetIndex] ||
		(sourcePageKey === targetPageKey && sourceIndex === targetIndex)
	) {
		return;
	}

	const source = sourceSlots[sourceIndex];
	const target = targetSlots[targetIndex];
	if (!source || source.type === 'none') return;

	if (target.type === 'none') {
		targetSlots[targetIndex] = { ...source };
		sourceSlots[sourceIndex] = createEmptySkillSlot(sourcePageKey);
	} else {
		sourceSlots[sourceIndex] = { ...target };
		targetSlots[targetIndex] = { ...source };
	}

	preferences.save();
	renderSkillSlots(root);
}

function renderSkillSlots(root) {
	const container = root.querySelector('#ah-skill-slots-grid');
	if (!container) return;
	container.innerHTML = '';
	const skillWarning = root.querySelector('.ah-skill-warning');
	const skillHint = root.querySelector('.ah-skill-hint');
	if (skillHint) skillHint.hidden = currentSkillPage === 3;
	if (skillWarning) skillWarning.hidden = currentSkillPage !== 3;

	const prefKey = getSkillPageKey();
	let preferencesUpdated = false;
	preferences[prefKey] = Array.from({ length: 8 }, (_, index) => {
		const previous = preferences[prefKey]?.[index] || {};
		const defaultInterval = prefKey === 'skillsBuff' ? 60 : 5;
		const configuredInterval = Number(previous.interval);
		const interval = Math.min(
			3600,
			Math.max(
				1,
				Math.round(
					Number.isFinite(configuredInterval) && configuredInterval > 0 ? configuredInterval : defaultInterval
				)
			)
		);
		if (previous.interval !== interval || Object.hasOwn(previous, 'autoCooldown')) preferencesUpdated = true;
		const normalized = { type: 'none', key: 0, skillId: 0, level: 1, ...previous, interval };
		delete normalized.autoCooldown;
		return normalized;
	});
	if (preferencesUpdated) preferences.save();
	const list = preferences[prefKey];

	for (let i = 0; i < 8; i++) {
		const slot = list[i] || { type: 'none', key: 0, skillId: 0, level: 1 };
		const box = document.createElement('div');
		box.className = 'ah-slot-box';

		box.innerHTML = `
			<div class="ah-slot-header">
				<span>Slot ${i + 1}</span>
			</div>
			<div class="ah-slot-icon-bg">
				<div class="ah-slot-icon-img"></div>
				<span class="ah-slot-lvl" style="display:none;"></span>
			</div>
			<div class="ah-buff-timing ah-skill-timing">
				<input type="number" class="ah-buff-sec ah-skill-interval" min="1" max="3600" value="${slot.interval}" aria-label="Intervallo in secondi">
				<div class="ah-skill-stepper" aria-label="Modifica intervallo">
					<button type="button" class="ah-skill-step" data-step="1" aria-label="Aumenta intervallo">▲</button>
					<button type="button" class="ah-skill-step" data-step="-1" aria-label="Diminuisci intervallo">▼</button>
				</div>
			</div>
		`;

		const iconBg = box.querySelector('.ah-slot-icon-bg');
		const iconImg = box.querySelector('.ah-slot-icon-img');
		const lvlBadge = box.querySelector('.ah-slot-lvl');
		const intervalInput = box.querySelector('.ah-skill-interval');
		const stepButtons = box.querySelectorAll('.ah-skill-step');

		iconBg.title = slot.type !== 'none'
			? 'Trascina su un altro slot per spostare o fuori dal riquadro per rimuovere'
			: 'Trascina una skill qui';
		setGrfBackground(iconBg, 'autohunt/skillslot_autohunt.bmp');
		stopGameMousePropagation(iconBg);
		iconBg.draggable = slot.type !== 'none';
		iconBg.addEventListener('dragstart', event => {
			if (slot.type === 'none') {
				event.preventDefault();
				return;
			}
			setAutoCombatSlotDrag(event, { kind: 'skill', pageKey: prefKey, index: i });
			iconBg.classList.add('dragging');
		});
		iconBg.addEventListener('dragend', event => {
			iconBg.classList.remove('dragging');
			if (event.dataTransfer?.dropEffect === 'none') clearSkillSlot(prefKey, i, root);
		});

		// Update slot icon & badge
		updateSlotDisplay(iconImg, lvlBadge, slot);

		intervalInput.addEventListener('change', () => {
			const interval = Math.min(3600, Math.max(1, Math.round(Number(intervalInput.value) || 1)));
			intervalInput.value = String(interval);
			preferences[prefKey][i].interval = interval;
			preferences.save();
		});
		stepButtons.forEach(button => {
			stopGameMousePropagation(button);
			button.addEventListener('click', () => {
				const step = Number(button.dataset.step) || 0;
				const interval = Math.min(3600, Math.max(1, Number(intervalInput.value) + step || 1));
				intervalInput.value = String(interval);
				intervalInput.dispatchEvent(new Event('change', { bubbles: true }));
			});
		});

		// Right click on slot clears it
		box.addEventListener('contextmenu', e => {
			e.preventDefault();
			clearSkillSlot(prefKey, i, root);
		});

		// Only the GRF slot frame accepts drops.
		iconBg.addEventListener('dragover', e => {
			e.preventDefault();
			e.dataTransfer.dropEffect = hasAutoCombatSlotDrag(e) ? 'move' : 'copy';
			iconBg.classList.add('drag-hover');
		});

		iconBg.addEventListener('dragleave', e => {
			if (!iconBg.contains(e.relatedTarget)) iconBg.classList.remove('drag-hover');
		});

		iconBg.addEventListener('drop', e => {
			e.preventDefault();
			e.stopPropagation();
			iconBg.classList.remove('drag-hover');

			const slotDrag = getAutoCombatSlotDrag(e);
			if (slotDrag) {
				if (slotDrag.kind === 'skill') {
					moveSkillSlot(slotDrag.pageKey, Number(slotDrag.index), prefKey, i, root);
				}
				return;
			}

			let dragData = null;
			try {
				dragData = JSON.parse(e.dataTransfer.getData('Text'));
			} catch (_err) {
				dragData = window._OBJ_DRAG_;
			}
			if (!dragData && window._OBJ_DRAG_) dragData = window._OBJ_DRAG_;

			if (dragData) {
				const isSkill = dragData.type === 'skill' || dragData.isSkill;
				const skObj = dragData.data || dragData;
				const skId = Number(skObj.SKID || skObj.ID || 0);

				if (isSkill && skId > 0) {
					const skLvl = Number(skObj.selectedLevel || skObj.level || skObj.count || 1);
					preferences[prefKey][i] = {
						...preferences[prefKey][i],
						type: 'skill',
						skillId: skId,
						level: skLvl,
						key: 0
					};
					preferences.save();
					renderSkillSlots(root);
				}
			}
		});

		container.appendChild(box);
	}
}

function updateSlotDisplay(iconImg, lvlBadge, slot) {
	if (!iconImg) return;
	let targetSkillId = 0;
	let levelText = '';

	if (slot.type === 'shortcut') {
		const sc = ShortCut._list && ShortCut._list[Number(slot.key)];
		if (sc && sc.isSkill && sc.ID) {
			targetSkillId = sc.ID;
			levelText = `F${(slot.key || 0) + 1}`;
		}
	} else if (slot.type === 'skill' && slot.skillId) {
		targetSkillId = Number(slot.skillId);
		levelText = `Lv ${slot.level || 1}`;
	}

	if (targetSkillId) {
		const file = SkillInfo[targetSkillId]?.Name || targetSkillId;
		Client.loadFile(`${DB.INTERFACE_PATH}item/${file}.bmp`, url => {
			iconImg.style.backgroundImage = `url(${url})`;
		});
		if (lvlBadge) {
			lvlBadge.textContent = levelText;
			lvlBadge.style.display = '';
		}
	} else {
		iconImg.style.backgroundImage = 'none';
		if (lvlBadge) lvlBadge.style.display = 'none';
	}
}

// -------------------------------------------------------------
// ITEM BUFF SLOTS RENDERING (8 Slots) & DRAG & DROP
// -------------------------------------------------------------
function renderItemBuffSlots(root) {
	const container = root.querySelector('#ah-item-slots-grid');
	if (!container) return;
	container.innerHTML = '';
	preferences.buffItems = Array.from({ length: 8 }, (_, index) => ({
		itemId: 0,
		interval: 60,
		autoDuration: false,
		...(Array.isArray(preferences.buffItems) ? preferences.buffItems[index] : {})
	}));
	const inventoryItems = (Inventory.getUI().list || []).filter(item => item && item.ITID && item.count > 0);

	for (let i = 0; i < 8; i++) {
		const slot = preferences.buffItems[i];
		const selectedItem = inventoryItems.find(item => Number(item.ITID) === Number(slot.itemId));
		const selectedInfo = slot.itemId ? DB.getItemInfo(slot.itemId) : null;
		const slotItemIsBuff = slot.itemId ? isBuffConsumable(selectedItem || { ITID: Number(slot.itemId) }) : false;
		const box = document.createElement('div');
		box.className = 'ah-slot-box';
		box.dataset.buffItemSlot = String(i);

		box.innerHTML = `
			<div class="ah-slot-header">
				<span>Buff ${i + 1}</span>
			</div>
			<div class="ah-slot-icon-bg">
				<div class="ah-slot-icon-img"></div>
			</div>
			<div class="ah-buff-timing">
				<input type="number" class="ah-buff-sec" min="5" max="3600" value="${slot.interval || 60}" aria-label="Intervallo in secondi">
				<label class="ah-buff-auto-label">
					<input type="checkbox" class="ah-buff-auto" aria-label="Rileva automaticamente la durata">
					Auto
				</label>
			</div>
			<div class="ah-buff-duration"></div>
		`;

		const iconBg = box.querySelector('.ah-slot-icon-bg');
		const iconImg = box.querySelector('.ah-slot-icon-img');
		const inputSec = box.querySelector('.ah-buff-sec');
		const autoDuration = box.querySelector('.ah-buff-auto');
		const durationLabel = box.querySelector('.ah-buff-duration');

		setGrfBackground(iconBg, 'autohunt/itemslot_autohunt.bmp');
		stopGameMousePropagation(iconBg);
		iconBg.draggable = Number(slot.itemId) > 0;
		iconBg.addEventListener('dragstart', event => {
			if (!(Number(preferences.buffItems[i]?.itemId) > 0)) {
				event.preventDefault();
				return;
			}
			setAutoCombatSlotDrag(event, { kind: 'buffItem', index: i });
			iconBg.classList.add('dragging');
		});
		iconBg.addEventListener('dragend', event => {
			iconBg.classList.remove('dragging');
			if (event.dataTransfer?.dropEffect === 'none') clearBuffItemSlot(i, root);
		});

		autoDuration.checked = !!slot.autoDuration;
		inputSec.disabled = autoDuration.checked;
		updateBuffItemIcon(iconImg, slot.itemId);
		const itemName = selectedItem
			? DB.getItemName(selectedItem)
			: selectedInfo?.identifiedDisplayName || (slot.itemId ? `Item #${slot.itemId}` : 'Slot buff vuoto');
		iconBg.title = !slotItemIsBuff && slot.itemId
			? `${itemName}: non è un potenziamento. Trascina fuori dal riquadro per rimuoverlo`
			: `${itemName}. Trascina qui un cibo o un consumabile potenziante; trascina fuori per rimuovere`;
		updateBuffDurationLabel(slot, durationLabel);

		autoDuration.addEventListener('change', () => {
			preferences.buffItems[i] = { ...preferences.buffItems[i], autoDuration: autoDuration.checked };
			inputSec.disabled = autoDuration.checked;
			preferences.save();
			updateBuffDurationLabel(preferences.buffItems[i], durationLabel);
		});

		inputSec.addEventListener('change', () => {
			const interval = Math.min(3600, Math.max(5, Number(inputSec.value) || 60));
			inputSec.value = interval;
			preferences.buffItems[i] = { ...preferences.buffItems[i], interval };
			preferences.save();
		});

		container.appendChild(box);
	}
}

function clearBuffItemSlot(index, root) {
	const slot = preferences.buffItems?.[index];
	if (!slot) return;

	preferences.buffItems[index] = { ...slot, itemId: 0 };
	preferences.save();
	renderItemBuffSlots(root);
}

function moveBuffItemSlot(sourceIndex, targetIndex, root) {
	const slots = preferences.buffItems;
	if (
		!Array.isArray(slots) ||
		!Number.isInteger(sourceIndex) ||
		!Number.isInteger(targetIndex) ||
		!slots[sourceIndex]?.itemId ||
		!slots[targetIndex] ||
		sourceIndex === targetIndex
	) {
		return;
	}

	const source = { ...slots[sourceIndex] };
	const target = { ...slots[targetIndex] };
	if (target.itemId) {
		slots[sourceIndex] = target;
		slots[targetIndex] = source;
	} else {
		slots[targetIndex] = source;
		slots[sourceIndex] = { itemId: 0, interval: 60, autoDuration: false };
	}

	preferences.save();
	renderItemBuffSlots(root);
}

function setupBuffItemSlotDrop(root) {
	const container = root.querySelector('#ah-item-slots-grid');
	if (!container || container.dataset.dropBound) return;
	container.dataset.dropBound = 'true';

	container.addEventListener('dragover', event => {
		const icon = event.target.closest('.ah-slot-icon-bg');
		if (!icon || !container.contains(icon)) return;
		const box = event.target.closest('.ah-slot-box[data-buff-item-slot]');
		if (!box) return;
		event.preventDefault();
		event.dataTransfer.dropEffect = hasAutoCombatSlotDrag(event) ? 'move' : 'copy';
		icon.classList.add('drag-hover');
	});

	container.addEventListener('dragleave', event => {
		const icon = event.target.closest('.ah-slot-icon-bg');
		if (icon && !icon.contains(event.relatedTarget)) icon.classList.remove('drag-hover');
	});

	container.addEventListener('drop', event => {
		const icon = event.target.closest('.ah-slot-icon-bg');
		if (!icon || !container.contains(icon)) return;
		const box = event.target.closest('.ah-slot-box[data-buff-item-slot]');
		if (!box) return;
		event.preventDefault();
		event.stopPropagation();
		icon.classList.remove('drag-hover');

		const slotDrag = getAutoCombatSlotDrag(event);
		if (slotDrag) {
			if (slotDrag.kind === 'buffItem') {
				moveBuffItemSlot(Number(slotDrag.index), Number(box.dataset.buffItemSlot), root);
			}
			return;
		}

		const item = getDraggedItem(event);
		const index = Number(box.dataset.buffItemSlot);
		if (!item || !Number.isInteger(index) || !isBuffConsumable(item)) return;

		preferences.buffItems[index] = { ...preferences.buffItems[index], itemId: item.ITID };
		preferences.save();
		renderItemBuffSlots(root);
	});
}

function updateBuffItemIcon(iconImg, itemId) {
	if (!iconImg) return;
	const iconBg = iconImg.closest('.ah-slot-icon-bg');
	if (iconBg) iconBg.draggable = Number(itemId) > 0;
	if (iconBg) {
		iconBg.title = itemId
			? 'Trascina su un altro slot per spostare o fuori dal riquadro per rimuovere'
			: 'Trascina qui un cibo o un consumabile potenziante';
	}
	if (!itemId) {
		iconImg.style.backgroundImage = 'none';
		return;
	}
	const itemInfo = DB.getItemInfo(itemId);
	const resName = itemInfo.identifiedResourceName || itemId;
	Client.loadFile(`${DB.INTERFACE_PATH}item/${resName}.bmp`, url => {
		iconImg.style.backgroundImage = `url(${url})`;
	});
}

function isConsumableItem(item) {
	const info = DB.getItemInfo(item.ITID);
	const type = Number(item.type ?? info.type);
	if (![ItemType.HEALING, ItemType.USABLE, ItemType.DELAYCONSUME, ItemType.CASH].includes(type)) return false;
	return true;
}

function isBuffConsumable(item) {
	if (!isConsumableItem(item)) return false;
	const info = DB.getItemInfo(item.ITID);
	const name = `${info.identifiedDisplayName || ''} ${info.identifiedResourceName || ''}`;
	const description = `${info.identifiedDescriptionName || ''} ${info.unidentifiedDescriptionName || ''}`;
	return hasBuffEffect(`${name} ${description}`);
}

function hasBuffEffect(text) {
	return /(?:\b(?:increase|increases|increased|boost|boosts|raise|raises|enhance|enhances|awakening|concentration|blessing|attack|defense|defence|aspd|matk|mdef|atk|str|agi|vit|int|dex|luk|critical|flee|hit|drop rate|resistance)\b|aument\w*|increment\w*|potenzi\w*|miglior\w*|attacc\w*|difes\w*|agilit\w*|evasione|precisione|resistenz\w*|forza|destrezza|vitalit\w*|intelligenza|fortuna|velocit\w*)/i.test(
		text
	);
}

function getBuffDurationSeconds(itemId) {
	const numericItemId = Number(itemId);
	if (!numericItemId) return 0;
	if (observedBuffItemDurations.has(numericItemId)) return observedBuffItemDurations.get(numericItemId);
	if (buffItemDurationCache.has(numericItemId)) return buffItemDurationCache.get(numericItemId);

	const info = DB.getItemInfo(numericItemId);
	const description = `${info.identifiedDescriptionName || ''} ${info.unidentifiedDescriptionName || ''}`;
	if (!description.trim()) return 0;
	const durationPattern =
		/(\d+(?:[.,]\d+)?)\s*(hours?|hrs?|ore?|ora|minutes?|mins?|minuto|minuti?|min|seconds?|secs?|secondo|secondi?|sec)\b/gi;
	let durationSeconds = 0;
	let match;
	while ((match = durationPattern.exec(description))) {
		const amount = Number(match[1].replace(',', '.'));
		const unit = match[2].toLowerCase();
		if (/^(?:h|hour|hours|hr|hrs|ora|ore)/.test(unit)) durationSeconds += amount * 3600;
		else if (/^(?:min|minute|minutes|mins|minuto|minuti)/.test(unit)) durationSeconds += amount * 60;
		else durationSeconds += amount;
	}

	buffItemDurationCache.set(numericItemId, durationSeconds);
	return durationSeconds;
}

function getDisplayedStatusTimers() {
	const root = StatusIcons.getRoot();
	const timers = new Map();
	if (!root) return timers;

	root.querySelectorAll('#StatusIcons .state').forEach(state => {
		const description = state.querySelector('.description');
		const time = description?.querySelector('.time');
		if (!description || !time) return;

		const seconds = parseStatusTime(time.textContent);
		if (!seconds) return;
		const label = Array.from(description.children)
			.map(line => line.textContent.replace(time.textContent, '').trim())
			.filter(Boolean)
			.join(' ')
			.toLowerCase();
		if (label) timers.set(label, seconds);
	});

	return timers;
}

function getMatchingItemStatusRemaining(itemId, timers) {
	const info = DB.getItemInfo(itemId);
	const itemText = `${info.identifiedDisplayName || ''} ${info.identifiedResourceName || ''} ${
		info.identifiedDescriptionName || ''
	} ${info.unidentifiedDescriptionName || ''}`
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();
	const itemWords = new Set((itemText.match(/[a-z0-9]+/g) || []).filter(word => !STATUS_STOP_WORDS.has(word)));
	if (!itemWords.size) return 0;

	let bestScore = 0;
	let remaining = 0;
	timers.forEach((seconds, label) => {
		const statusText = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
		const statusWords = new Set(statusText.match(/[a-z0-9]+/g) || []);
		let score = Array.from(itemWords).filter(word => statusWords.has(word)).length;
		STATUS_KEYWORD_GROUPS.forEach(group => {
			if (group.some(word => itemText.includes(word)) && group.some(word => statusText.includes(word))) {
				score++;
			}
		});
		if (score > bestScore) {
			bestScore = score;
			remaining = seconds;
		}
	});

	return remaining;
}

function parseStatusTime(value) {
	const text = String(value || '').trim().toLowerCase();
	const minutes = text.match(/(\d+)\s*(?:minutes?|minuto|minuti?|mins?|min)\b/i);
	const seconds = text.match(/(\d+)\s*(?:seconds?|secondo|secondi?|secs?|sec)\b/i);
	if (minutes || seconds) return (Number(minutes?.[1]) || 0) * 60 + (Number(seconds?.[1]) || 0);

	const numbers = text.match(/\d+/g);
	if (numbers?.length > 1) return Number(numbers[0]) * 60 + Number(numbers[1]);
	return numbers?.length === 1 ? Number(numbers[0]) : 0;
}

function observeActiveBuffDurations() {
	const currentStatusTimers = getDisplayedStatusTimers();
	const itemIds = new Set(
		(Array.isArray(preferences.buffItems) ? preferences.buffItems : [])
			.map(slot => Number(slot?.itemId) || 0)
			.filter(Boolean)
	);
	const currentCounts = new Map(Array.from(itemIds, itemId => [itemId, 0]));
	(Inventory.getUI().list || []).forEach(item => {
		const itemId = Number(item?.ITID) || 0;
		if (currentCounts.has(itemId)) currentCounts.set(itemId, Number(item.count) || 0);
	});

	currentCounts.forEach((count, itemId) => {
		const previousCount = lastInventoryCounts.get(itemId);
		if (previousCount !== undefined && count < previousCount) {
			const startedAt = Date.now();
			buffItemLastUsed.set(itemId, startedAt);
			pendingBuffItemEffects.set(itemId, {
				before: new Map(previousStatusTimers),
				startedAt
			});
		}
	});

	pendingBuffItemEffects.forEach((effect, itemId) => {
		if (Date.now() - effect.startedAt > 15000) {
			pendingBuffItemEffects.delete(itemId);
			return;
		}

		const refreshed = Array.from(currentStatusTimers, ([label, seconds]) => ({
			label,
			seconds,
			previous: effect.before.get(label) || 0
		})).filter(status => status.seconds > status.previous);
		const elapsed = Math.max(0, (Date.now() - effect.startedAt) / 1000);
		const duration = refreshed.length
			? Math.ceil(Math.max(...refreshed.map(status => status.seconds + elapsed)))
			: Math.ceil(getMatchingItemStatusRemaining(itemId, currentStatusTimers) + elapsed);
		if (!duration) return;

		observedBuffItemDurations.set(itemId, duration);
		buffItemLastUsed.set(itemId, effect.startedAt);
		pendingBuffItemEffects.delete(itemId);
		updateBuffDurationLabels();
	});

	lastInventoryCounts.clear();
	currentCounts.forEach((count, itemId) => lastInventoryCounts.set(itemId, count));
	previousStatusTimers = currentStatusTimers;
}

function updateBuffDurationLabels() {
	const root = component.getRoot();
	root.querySelectorAll('#ah-item-slots-grid .ah-slot-box').forEach((box, index) => {
		updateBuffDurationLabel(preferences.buffItems[index], box.querySelector('.ah-buff-duration'));
	});
}

function updateBuffDurationLabel(slot, label) {
	if (!slot || !label) return;
	const durationSeconds = getBuffDurationSeconds(slot.itemId);
	if (slot.autoDuration && durationSeconds) {
		const minutes = Math.floor(durationSeconds / 60);
		const seconds = durationSeconds % 60;
		label.textContent = minutes ? `Auto: ${minutes}m ${seconds ? `${seconds}s` : ''}`.trim() : `Auto: ${seconds}s`;
	} else if (slot.autoDuration) {
		label.textContent = 'Durata non rilevata; usa il tempo manuale';
	} else {
		label.textContent = 'Tempo manuale';
	}
	label.title = label.textContent;
}

// -------------------------------------------------------------
// POTION SLOT ICON HELPERS
// -------------------------------------------------------------
function setupPotionSliderVisuals(root) {
	[
		['.ah-range-hp1', 'hp', 134],
		['.ah-range-hp2', 'hp', 134],
		['.ah-range-sp1', 'sp', 134],
		['.ah-range-sp2', 'sp', 134],
		['.ah-range-maxweight', 'hp', 220]
	].forEach(([selector, resource, width]) => {
		const input = root.querySelector(selector);
		const fill = input?.closest('.ah-potion-slider-wrap')?.querySelector('.ah-potion-slider-fill');
		if (!input || !fill) return;

		setGrfBackground(fill, `autohunt/setting_potion/slider_gage_${resource}.bmp`);
		fill.style.backgroundSize = `${width}px 9px`;
		fill.style.backgroundPosition = 'left center';
		Client.loadFile(`${DB.INTERFACE_PATH}autohunt/setting_potion/slider_thumb_${resource}.bmp`, url => {
			input.style.setProperty('--ah-potion-thumb-image', `url("${url}")`);
		});
		stopGameMousePropagation(input);

		const updateFill = () => {
			const min = Number(input.min) || 0;
			const max = Number(input.max) || 100;
			const value = Number(input.value) || 0;
			const progress = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
			fill.style.width = `${width * progress}px`;
		};
		input.addEventListener('input', updateFill);
		updateFill();
	});
}

function setupPotionStepButtons(root) {
	root.querySelectorAll('.ah-potion-step').forEach(button => {
		const direction = button.classList.contains('ah-potion-step-left') ? 'l' : 'r';
		setGrfBackground(button, `autohunt/setting_potion/chr_arrow_${direction}_out.bmp`);
		stopGameMousePropagation(button);
		button.addEventListener('click', event => {
			event.preventDefault();
			event.stopPropagation();
			const input = button.closest('.ah-potion-box')?.querySelector('input[type="range"]');
			if (!input) return;
			const min = Number(input.min) || 0;
			const max = Number(input.max) || 100;
			const step = Number(input.step) || 1;
			const value = Number(input.value) || 0;
			input.value = String(Math.max(min, Math.min(max, value + Number(button.dataset.step) * step)));
			input.dispatchEvent(new Event('input', { bubbles: true }));
		});
	});
}

function setupPotionToggle(root, prefKey) {
	const toggle = root.querySelector(`[data-potion-enabled="${prefKey}"]`);
	if (!toggle) return;

	const update = () => {
		const enabled = preferences[prefKey] !== false;
		setGrfBackground(toggle, `autohunt/setting_potion/toggle_${enabled ? 'on' : 'off'}.bmp`);
		toggle.setAttribute('aria-pressed', String(enabled));
	};
	update();
	stopGameMousePropagation(toggle);
	toggle.addEventListener('click', event => {
		event.preventDefault();
		event.stopPropagation();
		preferences[prefKey] = preferences[prefKey] === false;
		preferences.save();
		update();
	});
}

function updatePotionIcon(root, prefKey) {
	const iconImg = root.querySelector(`[data-potion-key="${prefKey}"]`);
	if (!iconImg) return;
	const itid = preferences[prefKey];
	const iconBg = iconImg.closest('.ah-potion-slot-icon-bg');
	if (iconBg) iconBg.draggable = !!itid;
	if (iconBg) {
		iconBg.title = itid
			? 'Trascina su un altro slot compatibile o fuori dal riquadro per rimuovere'
			: 'Trascina qui una pozione compatibile';
	}
	if (!itid) {
		iconImg.style.backgroundImage = 'none';
		return;
	}
	const itemInfo = DB.getItemInfo(itid);
	const resName = itemInfo.identifiedResourceName || itid;
	Client.loadFile(`${DB.INTERFACE_PATH}item/${resName}.bmp`, url => {
		iconImg.style.backgroundImage = `url(${url})`;
	});
}

function setupPotionSlotDrop(root, prefKey) {
	const icon = root.querySelector(`.ah-potion-slot-icon-bg[data-potion-slot="${prefKey}"]`);
	if (!icon) return;

	stopGameMousePropagation(icon);
	icon.addEventListener('dragstart', event => {
		const itemId = Number(preferences[prefKey]) || 0;
		if (!itemId) {
			event.preventDefault();
			return;
		}
		setAutoCombatSlotDrag(event, { kind: 'potion', prefKey });
		icon.classList.add('dragging');
	});
	icon.addEventListener('dragend', event => {
		icon.classList.remove('dragging');
		icon.classList.remove('drag-hover');
		if (event.dataTransfer?.dropEffect === 'none') clearPotionSlot(prefKey, root);
	});

	icon.addEventListener('dragover', event => {
		event.preventDefault();
		event.dataTransfer.dropEffect = hasAutoCombatSlotDrag(event) ? 'move' : 'copy';
		icon.classList.add('drag-hover');
	});
	icon.addEventListener('dragleave', event => {
		if (!icon.contains(event.relatedTarget)) icon.classList.remove('drag-hover');
	});
	icon.addEventListener('drop', event => {
		event.preventDefault();
		event.stopPropagation();
		icon.classList.remove('drag-hover');

		const slotDrag = getAutoCombatSlotDrag(event);
		if (slotDrag) {
			if (slotDrag.kind === 'potion') movePotionSlot(slotDrag.prefKey, prefKey, root);
			return;
		}

		const item = getDraggedItem(event);
		if (!item || !isPotionCompatible(item, prefKey)) return;
		preferences[prefKey] = item.ITID;
		preferences.save();
		refreshItems(root);
	});
}

function clearPotionSlot(prefKey, root) {
	if (!['hpItem1', 'hpItem2', 'spItem1', 'spItem2'].includes(prefKey)) return;
	preferences[prefKey] = 0;
	preferences.save();
	refreshItems(root);
}

function movePotionSlot(sourceKey, targetKey, root) {
	const validKeys = ['hpItem1', 'hpItem2', 'spItem1', 'spItem2'];
	if (!validKeys.includes(sourceKey) || !validKeys.includes(targetKey) || sourceKey === targetKey) return;

	const sourceItemId = Number(preferences[sourceKey]) || 0;
	const targetItemId = Number(preferences[targetKey]) || 0;
	if (!sourceItemId || !isPotionCompatible({ ITID: sourceItemId }, targetKey)) return;
	if (targetItemId && !isPotionCompatible({ ITID: targetItemId }, sourceKey)) return;

	preferences[sourceKey] = targetItemId;
	preferences[targetKey] = sourceItemId;
	preferences.save();
	refreshItems(root);
}

function isPotionCompatible(item, prefKey) {
	const name = getHealingName(item);
	if (isHybridItem(item, name)) return true;
	return prefKey.startsWith('hp') ? isHpOnlyItem(item, name) : isSpOnlyItem(item, name);
}

function getDraggedItem(event) {
	let dragData = null;
	try {
		const text = event.dataTransfer?.getData('text/plain') || event.dataTransfer?.getData('Text');
		if (text) dragData = JSON.parse(text);
	} catch (_error) {
		dragData = null;
	}

	dragData = dragData || window._OBJ_DRAG_;
	if (!dragData || (dragData.type !== 'item' && !dragData.data?.ITID && !dragData.ITID && !dragData.itemId)) return null;
	const dragged = dragData.data || dragData.item || dragData;
	const ITID = Number(dragged.ITID || dragged.itemId || dragged.itemID || dragData.ITID || dragData.itemId || 0);
	if (!ITID) return null;
	return { ...dragged, ITID };
}

function setupReturnItemDrop(root) {
	const dropTarget = root.querySelector('.ah-return-item-drop');
	const iconBg = root.querySelector('.ah-return-item-icon-bg');
	const clearButton = root.querySelector('.ah-return-item-clear');
	if (!dropTarget || !iconBg || !clearButton) return;

	setGrfBackground(iconBg, 'autohunt/itemslot_autohunt.bmp');
	updateReturnItemIcon(root);

	dropTarget.addEventListener('dragover', event => {
		event.preventDefault();
		dropTarget.classList.add('drag-hover');
	});
	dropTarget.addEventListener('dragleave', () => dropTarget.classList.remove('drag-hover'));
	dropTarget.addEventListener('drop', event => {
		event.preventDefault();
		event.stopPropagation();
		dropTarget.classList.remove('drag-hover');
		const item = getDraggedItem(event);
		if (!item || !isButterflyWing(item.ITID)) return;
		preferences.returnItemId = item.ITID;
		preferences.save();
		updateReturnItemIcon(root);
	});

	clearButton.addEventListener('click', () => {
		preferences.returnItemId = 0;
		preferences.save();
		updateReturnItemIcon(root);
	});
}

function isButterflyWing(itemId) {
	if (!itemId) return false;
	const info = DB.getItemInfo(itemId);
	const name = `${info.identifiedDisplayName || ''} ${info.identifiedResourceName || ''}`;
	return /(?:^|[^a-z])butterfly[_\s]*wing(?:$|[^a-z])|(?:^|[^a-z])(?:ala|ali)[_\s]+(?:di[_\s]+)?farfalla(?:$|[^a-z])/i.test(name);
}

function updateReturnItemIcon(root) {
	const icon = root.querySelector('.ah-return-item-icon');
	const name = root.querySelector('.ah-return-item-name');
	const itemId = Number(preferences.returnItemId) || 0;
	if (!icon || !name) return;
	if (!itemId) {
		icon.style.backgroundImage = 'none';
		name.textContent = 'Trascina qui la Farfalla';
		return;
	}

	const info = DB.getItemInfo(itemId);
	name.textContent = info.identifiedDisplayName || `Item #${itemId}`;
	const resourceName = info.identifiedResourceName || itemId;
	Client.loadFile(`${DB.INTERFACE_PATH}item/${resourceName}.bmp`, url => {
		icon.style.backgroundImage = `url(${url})`;
	});
}

function getWeightPercent() {
	const entity = Session.Entity;
	if (!entity) return 0;
	const weight = Number(entity.weight);
	const maxWeight = Number(entity.max_weight);
	if (Number.isFinite(weight) && Number.isFinite(maxWeight) && maxWeight > 0) {
		return (weight / maxWeight) * 100;
	}
	return entity.isOverWeight ? 100 : 0;
}

function handleWeightReturn() {
	const limit = Number(preferences.maxWeightPercent) || 85;
	if (getWeightPercent() < limit) return false;
	if (!preferences.returnOnWeight) return true;

	const now = Date.now();
	if (now - lastReturnAttemptAt < 3000) return true;
	const itemId = Number(preferences.returnItemId) || 0;
	if (!itemId) return true;

	const item = (Inventory.getUI().list || []).find(entry => entry && Number(entry.ITID) === itemId && entry.count > 0);
	if (!item) return true;

	lastReturnAttemptAt = now;
	useItemByIndex(item.index);
	return true;
}

function getGroundItemId(entity) {
	const explicitId = Number(
		entity.ITID || entity.itemId || entity.itemID || entity.display?.ITID || entity.display?.itemId || 0
	);
	if (explicitId) return explicitId;

	const normalizeName = name =>
		String(name || '')
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.trim()
			.toLowerCase()
			.replace(/\s+/g, ' ');
	const displayName = normalizeName(entity.display?.name);
	if (!displayName) return 0;
	if (groundItemIdCache.has(displayName)) return groundItemIdCache.get(displayName);

	let matchedId = 0;
	let matchedLength = 0;
	Object.keys(ItemTable).forEach(itemId => {
		const item = ItemTable[itemId];
		if (!item) return;
		[item.identifiedDisplayName, item.unidentifiedDisplayName].forEach(name => {
			const normalizedName = normalizeName(name);
			if (normalizedName.length > matchedLength && displayName.includes(normalizedName)) {
				matchedId = Number(itemId);
				matchedLength = normalizedName.length;
			}
		});
	});

	groundItemIdCache.set(displayName, matchedId);
	return matchedId;
}

function getLootCategory(itemId) {
	const info = DB.getItemInfo(itemId) || {};
	const itemType = Number(info.type);
	const itemText = `${info.identifiedDisplayName || ''} ${info.unidentifiedDisplayName || ''} ${
		info.identifiedResourceName || ''
	}`
		.toLowerCase()
		.replace(/[_-]+/g, ' ');
	const itemIdNumber = Number(itemId);
	const isCard =
		itemType === ItemType.CARD ||
		isItemIdInRanges(itemIdNumber, LOOT_CARD_ID_RANGES) ||
		[
			info.identifiedDisplayName || '',
			info.unidentifiedDisplayName || '',
			info.identifiedResourceName || ''
		].some(name => LOOT_CARD_NAME_PATTERN.test(String(name).replace(/[_-]+/g, ' ')));
	if (isCard) return 'cards';

	const hasEquipmentMetadata =
		LOOT_EQUIPMENT_TYPES.has(itemType) ||
		isItemIdInRanges(itemIdNumber, LOOT_EQUIPMENT_ID_RANGES) ||
		Number(info.ClassNum) > 0 ||
		Number(info.slotCount) > 0;
	if (hasEquipmentMetadata) return 'equip';
	if (LOOT_NON_EQUIPMENT_TYPES.has(itemType)) return 'etc';
	if (LOOT_EQUIPMENT_NAME_PATTERN.test(itemText)) return 'equip';

	// Unknown and non-equipment items stay in ETC so they remain independently filterable.
	return 'etc';
}

function isItemIdInRanges(itemId, ranges) {
	return ranges.some(([minimum, maximum]) => itemId >= minimum && itemId <= maximum);
}

function canLootItem(entity) {
	const itemId = getGroundItemId(entity);
	if (!itemId) return false;

	switch (getLootCategory(itemId)) {
		case 'equip':
			return !!preferences.lootEquip;
		case 'cards':
			return !!preferences.lootCards;
		case 'etc':
			return !!preferences.lootEtc;
		default:
			return false;
	}
}

// -------------------------------------------------------------
// MONSTER LIST & SELECTION (uses only DB real IDs)
// -------------------------------------------------------------
function normalizeMonsterId(value) {
	const id = Number(value);
	return Number.isFinite(id) && id > 0 ? id & 0xffff : 0;
}

function getMapMonsterEntries() {
	const mapName = MapRenderer.currentMap || Session.mapState?.mapName || '';
	const entries = new Map();
	DB.getMapMonsterTypes(mapName).forEach(monster => {
		const id = normalizeMonsterId(monster.id);
		if (id) entries.set(String(id), monster.name || DB.getMonsterName(id));
	});
	return entries;
}

function refreshMonsters(root) {
	const monsterMap = getMapMonsterEntries();

	const container = root.querySelector('.ah-monster-list-container');
	const countEl = root.querySelector('.ah-monster-count');
	if (!container) return;
	container.innerHTML = '';

	const storedMonsterIds = Array.isArray(preferences.monsters) ? preferences.monsters : [];
	let selectedSet = new Set(storedMonsterIds.map(id => String(normalizeMonsterId(id))).filter(id => id !== '0'));
	const normalizedMonsterIds = Array.from(selectedSet);
	if (
		normalizedMonsterIds.length !== storedMonsterIds.length ||
		normalizedMonsterIds.some((id, index) => id !== String(storedMonsterIds[index]))
	) {
		preferences.monsters = normalizedMonsterIds;
		preferences.save();
	}
	let count = 0;

	monsterMap.forEach((name, id) => {
		count++;
		const row = document.createElement('div');
		row.className = 'ah-monster-item';
		const isChecked = selectedSet.has(id);
		const displayName = name || DB.getMonsterName(Number(id)) || `Monster ${id}`;

		row.innerHTML = '<span class="ah-custom-checkbox"></span><span class="ah-monster-name"></span>';

		const cb = row.querySelector('.ah-custom-checkbox');
		cb.dataset.id = id;
		const nameLabel = row.querySelector('.ah-monster-name');
		nameLabel.textContent = `${displayName} `;
		const idLabel = document.createElement('small');
		idLabel.style.color = '#7ca9df';
		idLabel.textContent = `(ID: ${id})`;
		nameLabel.appendChild(idLabel);
		setGrfBackground(cb, isChecked ? 'autohunt/checkbox_on_autohunt.bmp' : 'autohunt/checkbox_off_autohunt.bmp');

		row.addEventListener('click', () => {
			if (selectedSet.has(id)) {
				selectedSet.delete(id);
				setGrfBackground(cb, 'autohunt/checkbox_off_autohunt.bmp');
			} else {
				selectedSet.add(id);
				setGrfBackground(cb, 'autohunt/checkbox_on_autohunt.bmp');
			}
			preferences.monsters = Array.from(selectedSet);
			preferences.save();
			targetGID = 0;
		});

		container.appendChild(row);
	});

	if (countEl) countEl.textContent = `${count} tipi di mostri rilevati in mappa`;
}

function toggleAllMonsters(root) {
	const allIds = Array.from(getMapMonsterEntries().keys());
	const selected = new Set((preferences.monsters || []).map(id => String(normalizeMonsterId(id))));
	const allSelected = allIds.length > 0 && allIds.every(id => selected.has(id));
	preferences.monsters = allSelected ? [] : allIds;
	preferences.save();
	targetGID = 0;
	refreshMonsters(root);
}

// -------------------------------------------------------------
// POTIONS: HP / SP / HYBRID CLASSIFICATION
// -------------------------------------------------------------
function getHealingName(item) {
	return DB.getItemName(item, {
		showItemRefine: false,
		showItemGrade: false,
		showItemSlots: false,
		showItemPrefix: false,
		showItemPostfix: false,
		showItemOptions: false
	}).toLowerCase();
}

function getHealingDescription(item) {
	const info = DB.getItemInfo(item.ITID);
	return `${info.identifiedDescriptionName || ''} ${info.unidentifiedDescriptionName || ''}`.toLowerCase();
}

function isHybridItem(item, name) {
	if (HYBRID_ITEM_IDS.has(Number(item.ITID))) return true;
	if (/\b(royal jelly|honey|yggdrasil|miele|pappa reale|seme di yggdrasil|frutto di yggdrasil)\b/i.test(name)) return true;

	const info = DB.getItemInfo(item.ITID);
	if ((item.type ?? info.type) !== ItemType.HEALING) return false;
	const description = getHealingDescription(item);
	return /(?:\b(?:hp|health)\b.{0,40}\b(?:sp|mana)\b|\b(?:sp|mana)\b.{0,40}\b(?:hp|health)\b)/i.test(description);
}

function isSpOnlyItem(item, name) {
	if (PURE_SP_IDS.has(Number(item.ITID))) return true;
	if (isHybridItem(item, name)) return false;
	if (/\b(sp|mana|blue potion|blue herb|grape|strawberry|pozione blu|erba blu|uva|fragola)\b/i.test(name)) return true;
	if ((item.type ?? DB.getItemInfo(item.ITID).type) !== ItemType.HEALING) return false;
	const description = getHealingDescription(item);
	return /\b(?:sp|mana)\b/i.test(description) && !/\b(?:hp|health)\b/i.test(description);
}

function isHpOnlyItem(item, name) {
	if (isHybridItem(item, name)) return false;
	if (isSpOnlyItem(item, name)) return false;
	if (
		(item.type ?? DB.getItemInfo(item.ITID).type) === ItemType.HEALING ||
		/\b(hp|health potion|healing potion|red|orange|yellow|white|herb|fish|meat|apple|pozione|erba|mela|carne|pesce)\b/i.test(name)
	) return true;
	return false;
}

function refreshItems(root) {
	['hpItem1', 'hpItem2', 'spItem1', 'spItem2'].forEach(key => {
		updatePotionIcon(root, key);
	});
}

// -------------------------------------------------------------
// CORE COMBAT & SKILL EXECUTION
// -------------------------------------------------------------
function canAct() {
	return Session.Entity && Date.now() - lastAction > 300;
}

function canAttack() {
	return Session.Entity && Date.now() - lastAttackAction > 180;
}

function isPlayerCasting() {
	return Session.Entity && Session.Entity.action === Session.Entity.ACTION.SKILL;
}

function castSkillOnTarget(skillId, level, targetEntity) {
	if (!skillId || !Session.Entity) return false;
	const info = SkillInfo[skillId];
	const skill = SkillWindow.getUI()?.getSkillById?.(skillId);
	if (skill && skill.type === 0) return false;
	const targetType = Number.isInteger(skill?.type)
		? skill.type
		: targetEntity === Session.Entity
			? SkillTargetSelection.TYPE.SELF
			: SkillTargetSelection.TYPE.ENEMY;
	if (Date.now() - lastSkillAction < preferences.skillInterval) {
		return false;
	}

	// SP check
	const spCost = (info?.SpAmount && (info.SpAmount[level - 1] || info.SpAmount[0])) || 0;
	if (Session.Entity.life && Session.Entity.life.sp < spCost) {
		return false;
	}

	// Range check
	const skRange =
		skill?.attackRange || (info?.AttackRange && (info.AttackRange[level - 1] || info.AttackRange[0])) || 2;
	if (
		targetEntity &&
		targetEntity !== Session.Entity &&
		targetEntity.position
	) {
		const dist = Math.hypot(
			targetEntity.position[0] - Session.Entity.position[0],
			targetEntity.position[1] - Session.Entity.position[1]
		);
		if (dist > skRange + 1) {
			if (preferences.skillMovement) moveToTarget(targetEntity);
			return false;
		}
	}

	// Dispatch Packet
	if (targetEntity === Session.Entity) {
		if (
			targetType & SkillTargetSelection.TYPE.PLACE &&
			!(targetType & (SkillTargetSelection.TYPE.SELF | SkillTargetSelection.TYPE.FRIEND))
		) {
			return false;
		}
		const pkt = PACKETVER.value >= 20180307 ? new PACKET.CZ.USE_SKILL2() : new PACKET.CZ.USE_SKILL();
		pkt.SKID = skillId;
		pkt.selectedLevel = level;
		pkt.targetID = Session.Entity.GID;
		Network.sendPacket(pkt);
	} else if (targetType & SkillTargetSelection.TYPE.PLACE) {
		if (
			!targetEntity ||
			targetEntity.objecttype !== Entity.TYPE_MOB ||
			targetEntity.action === targetEntity.ACTION.DIE ||
			targetEntity.life?.hp === 0 ||
			!targetEntity.position ||
			EntityManager.get(targetEntity.GID) !== targetEntity
		) {
			return false;
		}
		const x = Math.round(targetEntity.position[0]);
		const y = Math.round(targetEntity.position[1]);
		if (preferences.skillMovement) {
			SkillTargetSelection.onUseSkillToPos(skillId, level, x, y);
		} else {
			const pkt =
				PACKETVER.value >= 20190904
					? new PACKET.CZ.USE_SKILL_TOGROUND3()
					: PACKETVER.value >= 20180307
						? new PACKET.CZ.USE_SKILL_TOGROUND2()
						: new PACKET.CZ.USE_SKILL_TOGROUND();
			pkt.SKID = skillId;
			pkt.selectedLevel = level;
			pkt.xPos = x;
			pkt.yPos = y;
			Session.Entity.lastSKID = skillId;
			Session.Entity.lastSkLvl = level;
			Network.sendPacket(pkt);
		}
	} else if (targetType & SkillTargetSelection.TYPE.SELF && !(targetType & SkillTargetSelection.TYPE.TARGET)) {
		return false;
	} else { // Single target skill on monster
		const pkt = PACKETVER.value >= 20180307 ? new PACKET.CZ.USE_SKILL2() : new PACKET.CZ.USE_SKILL();
		pkt.SKID = skillId;
		pkt.selectedLevel = level;
		pkt.targetID = targetEntity ? targetEntity.GID : Session.Entity.GID;
		Network.sendPacket(pkt);
	}

	lastSkillAction = Date.now();
	lastAction = lastSkillAction;
	return true;
}

function canUseSkillSlot(slot, slotKey) {
	const interval = Math.max(1, Number(slot.interval) || 1);
	const lastUsed = skillSlotLastUsed.get(slotKey) || 0;
	return Date.now() - lastUsed >= interval * 1000;
}

function isSkillSlotUnavailable(slotKey, skillId) {
	const unavailable = unavailableSkillSlots.get(slotKey);
	if (!unavailable) return false;
	if (
		Date.now() >= unavailable.expiresAt ||
		unavailable.inventorySignature !== getSkillInventorySignature() ||
		(skillId && unavailable.skillId !== skillId)
	) {
		unavailableSkillSlots.delete(slotKey);
		return false;
	}
	return true;
}

function getAttackSkillSlotId(slot) {
	if (slot?.type === 'skill') return Number(slot.skillId) || 0;
	if (slot?.type !== 'shortcut') return 0;
	const shortcut = ShortCut._list?.[Number(slot.key)];
	return shortcut?.isSkill ? Number(shortcut.ID) || 0 : 0;
}

function allAttackSkillSlotsUnavailable() {
	const slots = [...preferences.skillsPage1, ...preferences.skillsPage2]
		.map((slot, index) => ({
			slot,
			skillId: getAttackSkillSlotId(slot),
			slotKey: index < 8 ? `skillsPage1:${index}` : `skillsPage2:${index - 8}`
		}))
		.filter(({ skillId }) => skillId > 0);
	return slots.length === 0 || slots.every(({ slotKey, skillId }) => isSkillSlotUnavailable(slotKey, skillId));
}

function useSkillOnTarget(slot, targetEntity, slotKey) {
	if (!slot || slot.type === 'none' || !targetEntity) return false;
	if (!canUseSkillSlot(slot, slotKey)) return false;

	let skillId = 0;
	let level = 1;
	if (slot.type === 'shortcut') {
		const sc = ShortCut._list && ShortCut._list[Number(slot.key)];
		if (!sc || !sc.isSkill || !sc.ID) return false;
		skillId = Number(sc.ID);
		level = Number(sc.count) || 1;
	} else if (slot.type === 'skill' && slot.skillId) {
		skillId = Number(slot.skillId);
		level = Number(slot.level) || 1;
	}

	if (!skillId) return false;
	if (isSkillSlotUnavailable(slotKey, skillId)) return false;
	const lastCast = lastSkillAction;
	const previousMoveAction = Session.moveAction;
	const result = castSkillOnTarget(skillId, level, targetEntity);
	if (lastSkillAction !== lastCast) {
		recordSkillAttempt(slotKey, skillId, previousMoveAction);
	}
	return result;
}

function useNextAttackSkill(targetEntity) {
	const pages = [preferences.skillsPage1, preferences.skillsPage2];
	const slotCount = 16;
	for (let offset = 0; offset < slotCount; offset++) {
		const slotIndex = (nextAttackSkillSlot + offset) % slotCount;
		const pageIndex = slotIndex < 8 ? 0 : 1;
		const pageSlotIndex = slotIndex % 8;
		const slot = pages[pageIndex][pageSlotIndex];
		if (useSkillOnTarget(slot, targetEntity, `skillsPage${pageIndex + 1}:${pageSlotIndex}`)) {
			nextAttackSkillSlot = (slotIndex + 1) % slotCount;
			return true;
		}
	}
	return false;
}

function castBuffSkill(slot, slotKey) {
	if (!slot || slot.type === 'none' || !Session.Entity) return false;
	let skillId = 0;
	let level = 1;

	if (slot.type === 'shortcut') {
		const sc = ShortCut._list && ShortCut._list[Number(slot.key)];
		if (!sc || !sc.isSkill || !sc.ID) return false;
		skillId = sc.ID;
		level = sc.count || 1;
	} else if (slot.type === 'skill') {
		skillId = Number(slot.skillId);
		level = Number(slot.level) || 1;
	}

	if (!skillId) return false;
	if (isSkillSlotUnavailable(slotKey, skillId)) return false;
	if (!canUseSkillSlot(slot, slotKey)) return false;

	const previousMoveAction = Session.moveAction;
	if (castSkillOnTarget(skillId, level, Session.Entity)) {
		recordSkillAttempt(slotKey, skillId, previousMoveAction);
		return true;
	}
	return false;
}

function castNextBuffSkill() {
	const slots = preferences.skillsBuff;
	const slotCount = slots.length;
	for (let offset = 0; offset < slotCount; offset++) {
		const slotIndex = (nextBuffSkillSlot + offset) % slotCount;
		if (castBuffSkill(slots[slotIndex], `skillsBuff:${slotIndex}`)) {
			nextBuffSkillSlot = (slotIndex + 1) % slotCount;
			return true;
		}
	}
	return false;
}

function useItemByIndex(index) {
	if (!index || !canAct()) return;
	const packet = PACKETVER.value >= 20180307 ? new PACKET.CZ.USE_ITEM2() : new PACKET.CZ.USE_ITEM();
	packet.index = index;
	packet.AID = Session.Entity.GID;
	Network.sendPacket(packet);
	lastAction = Date.now();
}

function usePotionByITID(itid) {
	if (!itid || !canAct()) return false;
	const item = (Inventory.getUI().list || []).find(it => it && Number(it.ITID) === Number(itid) && it.count > 0);
	if (!item) return false;
	useItemByIndex(item.index);
	return true;
}

function attackEntity(entity) {
	if (!canAttack()) return false;
	const packet = PACKETVER.value >= 20180307 ? new PACKET.CZ.REQUEST_ACT2() : new PACKET.CZ.REQUEST_ACT();
	packet.action = 7;
	packet.targetGID = entity.GID;
	Network.sendPacket(packet);
	lastAttackAction = Date.now();
	return true;
}

// -------------------------------------------------------------
// GAME LOOP (TICK)
// -------------------------------------------------------------
function tick() {
	if (!isGameplayReady()) {
		removeIcon();
		return;
	}

	if (!document.getElementById('autoCombatHudIcon')) {
		addIcon();
	}

	recoverStalledSkillAttempt();

	const life = Session.Entity.life;
	if (!life || life.hp <= 0) return;
	observeActiveBuffDurations();

	// 1. Potions: 2 HP slots, 2 SP slots (by ITID)
	if (preferences.autoPotion && life.hp_max > 0) {
		const hpPct = (life.hp / life.hp_max) * 100;
		const hpThresholdsMatch = Number(preferences.hpPercent1) === Number(preferences.hpPercent2);
		if (
			preferences.hpItem2Enabled !== false &&
			preferences.hpItem2 &&
			hpPct <= preferences.hpPercent2 &&
			!(hpThresholdsMatch && preferences.hpItem1Enabled !== false && preferences.hpItem1)
		) {
			usePotionByITID(preferences.hpItem2);
		} else if (preferences.hpItem1Enabled !== false && preferences.hpItem1 && hpPct <= preferences.hpPercent1) {
			usePotionByITID(preferences.hpItem1);
		}
	}
	if (preferences.autoPotion && life.sp_max > 0) {
		const spPct = (life.sp / life.sp_max) * 100;
		const spThresholdsMatch = Number(preferences.spPercent1) === Number(preferences.spPercent2);
		if (
			preferences.spItem2Enabled !== false &&
			preferences.spItem2 &&
			spPct <= preferences.spPercent2 &&
			!(spThresholdsMatch && preferences.spItem1Enabled !== false && preferences.spItem1)
		) {
			usePotionByITID(preferences.spItem2);
		} else if (preferences.spItem1Enabled !== false && preferences.spItem1 && spPct <= preferences.spPercent1) {
			usePotionByITID(preferences.spItem1);
		}
	}

	if (isPendingSkillMoveAction()) return;

	// 2. Buff Items (8 slots)
	if (preferences.autoBuffItem && canAct()) {
		const now = Date.now();
		preferences.buffItems.forEach(slot => {
			if (!slot || !slot.itemId) return;
			const itemId = Number(slot.itemId);
			const item = (Inventory.getUI().list || []).find(it => it && Number(it.ITID) === itemId && it.count > 0);
			if (!item || !isBuffConsumable(item)) return;
			let last = buffItemLastUsed.get(itemId);
			let duration = slot.autoDuration ? getBuffDurationSeconds(itemId) : 0;
			if (slot.autoDuration && last === undefined) {
				const activeRemaining = getMatchingItemStatusRemaining(itemId, previousStatusTimers);
				if (activeRemaining) {
					if (activeRemaining > duration) {
						duration = activeRemaining;
						observedBuffItemDurations.set(itemId, duration);
					}
					last = now - Math.max(0, duration - activeRemaining) * 1000;
					buffItemLastUsed.set(itemId, last);
				}
			}
			const intervalMs = (duration || Number(slot.interval) || 60) * 1000;
			if (now - (last || 0) >= intervalMs) {
				useItemByIndex(item.index);
				buffItemLastUsed.set(itemId, now);
			}
		});
	}

	// 3. Buff Skills (Page 3)
	const canAutoAttack = preferences.enabled && preferences.attack;
	const canAutoSkill = preferences.enabled && preferences.autoSkill;
	const spPct = life.sp_max > 0 ? (life.sp / life.sp_max) * 100 : 100;
	const lowSpNormalOnly =
		canAutoSkill && preferences.lowSpNormalAttack && spPct <= preferences.lowSpPercent;
	if (canAutoSkill && !lowSpNormalOnly && canAct() && canContinueSkillRotation()) {
		castNextBuffSkill();
	}

	// 4. Stop looting at the configured weight threshold and optionally return.
	const weightReturnPending = handleWeightReturn();
	const canLoot = preferences.loot && !weightReturnPending;

	// 5. Looting
	if (canLoot) {
		if (pendingPickupGID) {
			if (Date.now() - pendingPickupAt < PICKUP_CONFIRM_TIMEOUT) return;
			const timedOutGID = pendingPickupGID;
			clearPickupRequest();
			if (EntityManager.get(timedOutGID)) {
				registerPickupFailure(timedOutGID);
			} else {
				pickupFailures.delete(timedOutGID);
				ignoredPickupGIDs.delete(timedOutGID);
			}
		}

		const item = getGroundItem();
		if (item) {
			if (!canAct()) return;
			if (moveToTarget(item)) return;
			const packet = PACKETVER.value >= 20180307 ? new PACKET.CZ.ITEM_PICKUP2() : new PACKET.CZ.ITEM_PICKUP();
			const gid = Number(item.GID);
			packet.ITAID = gid;
			pendingPickupGID = gid;
			pendingPickupAt = Date.now();
			Network.sendPacket(packet);
			lastAction = Date.now();
			return;
		}
	}

	// 6. Targeting & Skill Spam Loop
	if (canAutoAttack || canAutoSkill) {
		const target = getTarget();
		if (target) {
			if (canContinueSkillRotation()) {
				let skillExecuted = false;
				const allowSkills = canAutoSkill && !lowSpNormalOnly;

				if (allowSkills) {
					skillExecuted = useNextAttackSkill(target);
				}

				if (
					!skillExecuted &&
					(canAutoAttack || lowSpNormalOnly || (canAutoSkill && allAttackSkillSlotsUnavailable()))
				) {
					if (moveToTarget(target)) return;
					if (attackEntity(target)) skillFailureRecovery = false;
				}
			}
		} else if (canAutoAttack || (canAutoSkill && preferences.skillMovement)) {
			if (canContinueSkillRotation()) wander();
		}
	}
}

// -------------------------------------------------------------
// TARGETING & MOVEMENT
// -------------------------------------------------------------
function isUnreachableTarget(gid) {
	const ignoredUntil = unreachableTargets.get(Number(gid)) || 0;
	if (ignoredUntil && ignoredUntil > Date.now()) return true;
	if (ignoredUntil) unreachableTargets.delete(Number(gid));
	return false;
}

function resetTargetProgress() {
	trackedTargetGID = 0;
	trackedPlayerPosition = null;
	targetStuckSince = 0;
}

function markTargetUnreachable(gid) {
	unreachableTargets.set(Number(gid), Date.now() + UNREACHABLE_TARGET_COOLDOWN);
	if (targetGID === gid) targetGID = 0;
	resetTargetProgress();
}

function moveToTarget(entity) {
	if (!Session.Entity || !entity || !entity.position) return false;
	const dx = entity.position[0] - Session.Entity.position[0];
	const dy = entity.position[1] - Session.Entity.position[1];
	if (Math.hypot(dx, dy) <= 2) return false;

	const gid = Number(entity.GID);
	const playerX = Session.Entity.position[0];
	const playerY = Session.Entity.position[1];

	if (trackedTargetGID !== gid) {
		trackedTargetGID = gid;
		trackedPlayerPosition = { x: playerX, y: playerY };
		targetStuckSince = Date.now();
	} else if (
		trackedPlayerPosition &&
		Math.hypot(playerX - trackedPlayerPosition.x, playerY - trackedPlayerPosition.y) >= 1
	) {
		trackedPlayerPosition = { x: playerX, y: playerY };
		targetStuckSince = Date.now();
	}

	if (Date.now() - targetStuckSince >= TARGET_STUCK_TIMEOUT) {
		markTargetUnreachable(gid);
		return true;
	}

	if (!canAttack()) return true;
	const packet = PACKETVER.value >= 20180307 ? new PACKET.CZ.REQUEST_MOVE2() : new PACKET.CZ.REQUEST_MOVE();
	packet.dest[0] = Math.round(entity.position[0]);
	packet.dest[1] = Math.round(entity.position[1]);
	Network.sendPacket(packet);
	lastAttackAction = Date.now();
	return true;
}

function isAllowedMonster(entity) {
	if (!preferences.monsters || preferences.monsters.length === 0) return false;

	const selected = new Set(
		(Array.isArray(preferences.monsters) ? preferences.monsters : [])
			.map(id => String(normalizeMonsterId(id)))
			.filter(id => id !== '0')
	);
	// Use the real monster DB job ID from entity
	const candidates = [
		normalizeMonsterId(entity._job),
		normalizeMonsterId(entity.job),
		normalizeMonsterId(entity._effectiveJob)
	].filter(Boolean);

	return candidates.some(val => selected.has(String(val)));
}

function getTarget() {
	const current = targetGID ? EntityManager.get(targetGID) : null;
	if (
		current &&
		current.objecttype === Entity.TYPE_MOB &&
		current.action !== current.ACTION.DIE &&
		current.life.hp !== 0 &&
		isAllowedMonster(current) &&
		!isUnreachableTarget(current.GID)
	) {
		return current;
	}
	resetTargetProgress();
	targetGID = 0;
	let target = null;
	EntityManager.forEach(entity => {
		if (target || entity.objecttype !== Entity.TYPE_MOB || entity.action === entity.ACTION.DIE || entity.life.hp === 0) return;
		if (isUnreachableTarget(entity.GID)) return;
		if (!isAllowedMonster(entity)) return;
		target = entity;
		targetGID = entity.GID;
	});
	return target;
}

function wander() {
	if (!Session.Entity || Date.now() - lastWander < 1200 || !canAttack()) return;
	const origin = Session.Entity.position;
	const angle = Math.random() * Math.PI * 2;
	const distance = 8 + Math.floor(Math.random() * 13);
	const packet = PACKETVER.value >= 20180307 ? new PACKET.CZ.REQUEST_MOVE2() : new PACKET.CZ.REQUEST_MOVE();
	packet.dest[0] = Math.max(1, Math.round(origin[0] + Math.cos(angle) * distance));
	packet.dest[1] = Math.max(1, Math.round(origin[1] + Math.sin(angle) * distance));
	Network.sendPacket(packet);
	lastWander = Date.now();
	lastAttackAction = lastWander;
}

function getGroundItem() {
	let closest = null;
	let closestDistance = Infinity;
	EntityManager.forEach(entity => {
		if (entity.objecttype !== Entity.TYPE_ITEM && entity.objecttype !== Entity.TYPE_ITEM2) return;
		if (!canLootItem(entity)) return;
		const gid = Number(entity.GID);
		if (ignoredPickupGIDs.has(gid)) return;
		const dx = entity.position[0] - Session.Entity.position[0];
		const dy = entity.position[1] - Session.Entity.position[1];
		const distance = dx * dx + dy * dy;
		if (distance < closestDistance) {
			closest = entity;
			closestDistance = distance;
		}
	});
	return closest;
}

function registerPickupFailure(gid) {
	const count = (pickupFailures.get(gid) || 0) + 1;
	pickupFailures.set(gid, count);
	if (count >= MAX_PICKUP_ATTEMPTS) {
		ignoredPickupGIDs.add(gid);
	}
}

function clearPickupRequest() {
	pendingPickupGID = 0;
	pendingPickupAt = 0;
}

// -------------------------------------------------------------
// TIMER & WINDOW VISIBILITY
// -------------------------------------------------------------
function start() {
	if (!timer) {
		timer = setInterval(() => {
			tick();
		}, 180);
	}
}

function stop() {
	if (timer) {
		clearInterval(timer);
		timer = null;
	}
}

function open() {
	preferences.show = true;
	preferences.save();
	component._host.style.display = '';
	fitAutoCombatWindow();
	component.focus();
	const root = component.getRoot();
	refreshMonsters(root);
	refreshItems(root);
	renderSkillSlots(root);
	renderItemBuffSlots(root);
}

function close() {
	preferences.show = false;
	const left = Number.parseFloat(component._host.style.left);
	const top = Number.parseFloat(component._host.style.top);
	if (Number.isFinite(left)) preferences.x = left;
	if (Number.isFinite(top)) preferences.y = top;
	preferences.save();
	component._host.style.display = 'none';
}

function toggle() {
	if (preferences.show) close();
	else open();
}

function ensureGlobalStyles() {
	if (document.getElementById('autocombat-hud-styles')) return;
	const style = document.createElement('style');
	style.id = 'autocombat-hud-styles';
	style.textContent = `
		#autoCombatHudIcon {
			position: absolute !important;
			top: 28px !important;
			right: 145px !important;
			width: 43px !important;
			height: 43px !important;
			border-radius: 6px !important;
			cursor: none !important;
			user-select: none !important;
			z-index: 50 !important;
			background: #1c2331 !important;
			border: 1px solid #8797b1 !important;
			color: #e2edff !important;
			font: bold 11px Arial, sans-serif !important;
			box-sizing: border-box !important;
			animation: none !important;
			transition: none !important;
		}
	`;
	document.head.appendChild(style);
}

function addIcon() {
	let icon = document.getElementById('autoCombatHudIcon');
	if (icon && document.body.contains(icon)) {
		return;
	}

	if (icon) icon.remove();

	ensureGlobalStyles();

	icon = document.createElement('button');
	icon.id = 'autoCombatHudIcon';
	icon.type = 'button';
	icon.textContent = 'Auto';
	icon.title = 'Apri o chiudi AutoCombat';
	icon.setAttribute('aria-label', 'Apri o chiudi AutoCombat');

	stopGameMousePropagation(icon);

	icon.addEventListener('click', event => {
		event.stopPropagation();
		toggle();
	});

	icon.addEventListener('contextmenu', e => {
		e.preventDefault();
		e.stopPropagation();
	});

	icon.addEventListener('touchstart', event => {
		event.preventDefault();
		event.stopPropagation();
		toggle();
	}, { passive: false });

	icon.addEventListener('touchend', event => event.stopPropagation());

	document.body.appendChild(icon);
}

function removeIcon() {
	document.getElementById('autoCombatHudIcon')?.remove();
}

export default UIManager.addComponent(component);
