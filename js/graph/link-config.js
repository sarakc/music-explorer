// A link's hit test, hover and summary: every number they use. All are first tries, to be measured
// and settled by hand (docs/specs/2026-12-29-exploration-delivery.md, Experimental).
export const LINK = Object.freeze({
    hitPx: 6,        // a mouse this near a line is on it
    touchPx: 22,     // a finger: a 44 px target
    segments: 24,    // straight pieces a curve is measured in
    tiePx: 0.5,      // two lines this equally near (a crossing): the stronger connection
    hoverMs: 60,     // a pointer rests this long on a line before it lights, so crossing the map lights none
    reasons: 3,      // reasons in a summary; Info has them all
    cardGap: 12,     // px from the pressed spot to the summary
    cardEdge: 8,     // …and from it to the edge of the clear part of the map
});
