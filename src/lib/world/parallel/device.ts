/**
 * Whether this is a phone or a tablet, as far as a page can tell: its main
 * pointer is a finger. Their browsers close a page that takes more memory
 * than they allow it, which is far less than a desktop's do, and say neither
 * how much that is nor when it is near.
 */
export function isHandheld(): boolean {
	return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}
