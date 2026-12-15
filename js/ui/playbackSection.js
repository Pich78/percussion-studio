/**
 * js/ui/playbackSection.js
 *
 * Reconcile section-dependent controls and score rows on the playing page.
 */

// Measure children are the ruler, track rows, editing controls and separator.
// Compare at row granularity to keep unchanged backing tracks mounted. Snapshot
// the collections first because replaceWith moves elements out of the template.
const patchChildren = (current, incoming) => {
    const old = Array.from(current.children);
    const next = Array.from(incoming.children);
    next.forEach((element, index) => {
        const previous = old[index];
        if (!previous) {
            current.append(element);
        } else if (previous.matches('.measure-container') && element.matches('.measure-container')) {
            patchChildren(previous, element);
        } else if (!previous.isEqualNode(element)) {
            previous.replaceWith(element);
        }
    });
    for (const extra of old.slice(next.length)) extra.remove();
};

export const updatePlaybackSection = (root, view) => {
    const grid = root.querySelector('#tubs-scroll-container');
    if (!grid || !view) return false;

    // A template keeps the next section inert (no layout or image requests).
    // Only the marked surfaces depend on the section outside the score.
    const template = document.createElement('template');
    template.innerHTML = view.layout();
    const incoming = template.content.querySelector('#tubs-scroll-container');
    if (!incoming) return false;

    for (const region of template.content.querySelectorAll('[data-section-region]')) {
        const current = root.querySelector(`[data-section-region="${region.dataset.sectionRegion}"]`);
        if (!current || current.isEqualNode(region)) continue;
        const top = current.scrollTop;
        current.replaceWith(region);
        if (top) region.scrollTop = top;
    }

    grid.style.cssText = incoming.style.cssText;
    patchChildren(grid, incoming);
    return true;
};
