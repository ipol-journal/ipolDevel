(function () {
	'use strict';

	if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
		const script = document.createElement('script');
		script.type = 'module';
		script.src = 'https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js';
		document.head.appendChild(script);
	}

	let toastCounter = 0;

	function getToastRegion() {
		let region = document.getElementById('cp2-toast-region');
		if (!region) {
			region = document.createElement('div');
			region.id = 'cp2-toast-region';
			region.setAttribute('role', 'region');
			region.setAttribute('aria-label', 'Notifications');
			document.body.appendChild(region);
		}
		return region;
	}

	function announceMessage(message, type) {
		if (typeof document.ariaNotify === 'function') {
			document.ariaNotify(message, {
				priority: type === 'error' ? 'high' : 'normal',
			});
			return;
		}
		let liveRegion = document.getElementById('cp2-toast-live-region');
		if (!liveRegion) {
			const label = document.createElement('p');
			label.className = 'cp2-sr-only';
			label.textContent = 'Notifications';
			document.body.appendChild(label);

			liveRegion = document.createElement('div');
			liveRegion.id = 'cp2-toast-live-region';
			liveRegion.className = 'cp2-sr-only';
			liveRegion.setAttribute('aria-live', 'polite');
			document.body.appendChild(liveRegion);
		}
		liveRegion.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
		liveRegion.textContent = '';
		window.setTimeout(() => {
			liveRegion.textContent = message;
		}, 30);
	}

	/**
	 * Show a non-intrusive toast notification.
	 * @param {string} message
	 * @param {{ type?: 'info'|'success'|'warning'|'error', duration?: number }} [options]
	 */
	window.cp2Toast = function cp2Toast(message, options = {}) {
		const type = options.type || 'info';
		const defaultDuration = type === 'error' ? 0 : 5000;
		const duration = typeof options.duration === 'number' ? options.duration : defaultDuration;

		const region = getToastRegion();
		const priorFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const toastId = `cp2-toast-${++toastCounter}`;

		const toast = document.createElement('div');
		toast.id = toastId;
		toast.className = `cp2-toast cp2-toast--${type}`;
		toast.setAttribute('popover', 'manual');

		const text = document.createElement('p');
		text.className = 'cp2-toast__message';
		text.textContent = String(message);

		const closeBtn = document.createElement('button');
		closeBtn.type = 'button';
		closeBtn.className = 'cp2-toast__close';
		closeBtn.setAttribute('aria-label', 'Close notification');
		closeBtn.setAttribute('popovertarget', toastId);
		closeBtn.setAttribute('popovertargetaction', 'hide');
		closeBtn.textContent = '\u00d7';

		toast.appendChild(text);
		toast.appendChild(closeBtn);
		region.appendChild(toast);

		let timerId = null;
		function clearTimer() {
			if (timerId !== null) {
				window.clearTimeout(timerId);
				timerId = null;
			}
		}

		function scheduleDismiss() {
			if (duration <= 0) {
				return;
			}
			clearTimer();
			timerId = window.setTimeout(() => {
				if (toast.contains(document.activeElement)) {
					return;
				}
				if (typeof toast.hidePopover === 'function') {
					try {
						toast.hidePopover();
					} catch (_) {
						toast.remove();
					}
				} else {
					toast.remove();
				}
			}, duration);
		}

		toast.addEventListener('focusin', clearTimer);
		toast.addEventListener('focusout', () => {
			if (!toast.contains(document.activeElement)) {
				scheduleDismiss();
			}
		});

		toast.addEventListener('toggle', (event) => {
			if (event.newState === 'closed') {
				clearTimer();
				const wasFocused = toast.contains(document.activeElement);
				const nextToast = toast.nextElementSibling || toast.previousElementSibling;
				toast.remove();
				if (wasFocused) {
					const nextClose = nextToast?.querySelector('.cp2-toast__close');
					if (nextClose instanceof HTMLElement) {
						nextClose.focus();
					} else if (priorFocus && document.contains(priorFocus)) {
						priorFocus.focus();
					}
				}
			}
		});

		if (typeof toast.showPopover === 'function') {
			toast.showPopover();
		} else {
			toast.classList.add(':popover-open');
		}

		announceMessage(String(message), type);
		scheduleDismiss();
		return toast;
	};

	/**
	 * Show an accessible native <dialog> confirmation modal.
	 * @param {string} message
	 * @param {{ title?: string, confirmText?: string, cancelText?: string, danger?: boolean }} [options]
	 * @returns {Promise<boolean>}
	 */
	window.cp2Confirm = function cp2Confirm(message, options = {}) {
		const title = options.title || 'Confirm action';
		const confirmText = options.confirmText || 'Confirm';
		const cancelText = options.cancelText || 'Cancel';
		const danger = options.danger !== false;

		let dialog = document.getElementById('cp2-confirm-dialog');
		if (!dialog) {
			dialog = document.createElement('dialog');
			dialog.id = 'cp2-confirm-dialog';
			dialog.className = 'cp2-confirm-dialog';
			dialog.setAttribute('aria-labelledby', 'cp2-confirm-title');
			dialog.innerHTML = `
				<h1 id="cp2-confirm-title" class="cp2-confirm-dialog__title"></h1>
				<p id="cp2-confirm-message" class="cp2-confirm-dialog__message"></p>
				<form method="dialog" class="cp2-confirm-dialog__actions">
					<button type="submit" value="cancel" class="btn" autofocus></button>
					<button type="submit" value="confirm" class="btn"></button>
				</form>
			`;
			document.body.appendChild(dialog);
		}

		const titleEl = dialog.querySelector('#cp2-confirm-title');
		const messageEl = dialog.querySelector('#cp2-confirm-message');
		const cancelBtn = dialog.querySelector('button[value="cancel"]');
		const confirmBtn = dialog.querySelector('button[value="confirm"]');

		titleEl.textContent = title;
		messageEl.textContent = String(message);
		cancelBtn.textContent = cancelText;
		confirmBtn.textContent = confirmText;
		confirmBtn.className = danger ? 'btn btn-danger' : 'btn btn-add';

		return new Promise((resolve) => {
			function onClose() {
				const accepted = dialog.returnValue === 'confirm';
				dialog.returnValue = '';
				resolve(accepted);
			}
			dialog.addEventListener('close', onClose, { once: true });
			dialog.showModal();
		});
	};
})();
