// Adds DOM matchers such as toBeInTheDocument() and toHaveAccessibleName().
import '@testing-library/jest-dom';

// jsdom lacks a few browser APIs that Radix menus use for positioning and pointer handling.
// No-op stand-ins are enough: tests check behaviour and accessibility, not layout.
class ResizeObserverStub {
  observe(): void {
    // nothing to observe in jsdom
  }
  unobserve(): void {
    // nothing to observe in jsdom
  }
  disconnect(): void {
    // nothing to observe in jsdom
  }
}
globalThis.ResizeObserver ??= ResizeObserverStub;
// Tests marked `@jest-environment node` have no DOM at all.
if (typeof Element !== 'undefined') {
  Element.prototype.scrollIntoView ??= function scrollIntoView() {
    // no layout in jsdom
  };
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
}
