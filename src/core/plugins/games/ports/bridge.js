(() => {
	const config = window.islandGameSeed;
	const timers = new Map();
	const audioContexts = new Set();
	const heldKeys = new Map();
	const gameStorage = new Map();
	let game;
	let running = false;
	let muted = false;
	let pendingFrame;
	let frameId = 0;
	let painting = false;
	let timerId = 0;
	let time = performance.now();
	let lastTime = time;
	let lastReport = -Infinity;
	let keyMap = {};
	let allowRemap = true;

	const report = (type, data = {}) => parent.postMessage({ islandGame: type, ...data }, "*");

	function audio() {
		const Context = window.AudioContext || window.webkitAudioContext;
		const context = new Context();
		audioContexts.add(context);
		return context;
	}
	function syncAudio() {
		for (const context of audioContexts) {
			const action = running && !muted ? context.resume() : context.suspend();
			void action.catch(() => {});
		}
	}
	function startInterval(timer) {
		timer.handle = window.setInterval(() => {
			timer.callback();
			sample();
		}, timer.delay);
	}
	function setRunning(value) {
		if (value === running) return;
		running = value;
		if (!running) {
			for (const { key, code } of heldKeys.values()) {
				dispatchKey("keyup", key, code);
			}
			heldKeys.clear();
			window.dispatchEvent(new Event("island-game-pause"));
		}
		for (const timer of timers.values()) {
			if (running) startInterval(timer);
			else window.clearInterval(timer.handle);
		}
		syncAudio();
	}
	function paint() {
		if (!frameId && pendingFrame) {
			lastTime = performance.now();
			frameId = window.requestAnimationFrame(draw);
		}
	}
	function draw(now) {
		frameId = 0;
		painting = true;
		if (running) time += Math.min(50, Math.max(0, now - lastTime));
		lastTime = now;
		const callback = pendingFrame;
		pendingFrame = undefined;
		try {
			callback?.(time);
			sample(now);
		} finally {
			painting = false;
		}
		if (pendingFrame && running) frameId = window.requestAnimationFrame(draw);
	}
	function sample(now = performance.now(), force = false) {
		if (!running || !game) return;
		const state = game.read();
		if (force || !state.running || now - lastReport >= 160) {
			lastReport = now;
			const score = Math.max(0, Math.floor(Number(state.score) || 0));
			report(state.running ? "score" : "over", { score });
		}
		if (!state.running) setRunning(false);
	}

	function dispatchKey(type, key, code, repeat = false) {
		allowRemap = false;
		const target = document.querySelector("canvas") ?? document.body;
		target.dispatchEvent(new KeyboardEvent(type, { key, code, repeat, bubbles: true, cancelable: true }));
		allowRemap = true;
	}
	for (const type of ["keydown", "keyup"]) {
		window.addEventListener(
			type,
			(event) => {
				if (!allowRemap) return;
				if (!running || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) {
					event.stopImmediatePropagation();
					return;
				}
				if (type === "keydown" && event.code === "Escape") {
					event.preventDefault();
					event.stopImmediatePropagation();
					report("pause");
					return;
				}
				const mapped = Object.entries(keyMap).find(([, value]) => value === event.key || value === event.code)?.[0];
				const code = { jump: "Space", up: "ArrowUp", down: "ArrowDown" }[mapped] ?? event.code;
				const key = code === "Space" ? " " : code === event.code ? event.key : code;
				if (type === "keydown") heldKeys.set(event.code, { key, code });
				else heldKeys.delete(event.code);
				if (code !== event.code) {
					event.preventDefault();
					event.stopImmediatePropagation();
					dispatchKey(type, key, code, event.repeat);
				}
			},
			true,
		);
	}
	for (const type of ["mousedown", "pointerdown", "touchstart", "click"]) {
		window.addEventListener(
			type,
			(event) => {
				if (!running) {
					event.preventDefault();
					event.stopImmediatePropagation();
				}
			},
			{ capture: true, passive: false },
		);
	}

	window.addEventListener("message", (event) => {
		if (event.source !== parent || !game) return;
		const data = event.data;
		if (!data || typeof data !== "object") return;
		if (data.islandGame === "play") {
			keyMap = data.keyMap ?? {};
			muted = data.muted === true;
			setRunning(true);
			if (data.restart) game.start(data);
			const canvas = document.querySelector("canvas");
			if (canvas) {
				canvas.tabIndex = 0;
				canvas.focus({ preventScroll: true });
			}
			paint();
			sample(performance.now(), true);
		} else if (data.islandGame === "pause") {
			sample(performance.now(), true);
			setRunning(false);
		} else if (data.islandGame === "mute") {
			muted = data.muted === true;
			syncAudio();
		}
	});

	window.addEventListener("resize", paint);
	window.islandGame = {
		register(implementation) {
			game = implementation;
		},
		frame(callback) {
			pendingFrame = callback;
			if (!painting && (!game || running)) paint();
		},
		interval(callback, delay) {
			const timer = { callback, delay, handle: undefined };
			timers.set(++timerId, timer);
			if (running) startInterval(timer);
			return timerId;
		},
		clearInterval(id) {
			window.clearInterval(timers.get(id)?.handle);
			timers.delete(id);
		},
		audio,
		muted() {
			return muted || !running;
		},
		storage: {
			getItem(key) {
				if (key === "aaa_sfx") return muted ? "0" : "1";
				if (key === "aaa_bgm") return muted ? "0" : "1";
				return gameStorage.get(key) ?? (key === config.bestKey ? String(config.best) : null);
			},
			setItem(key, value) {
				gameStorage.set(key, String(value));
			},
		},
	};
})();
