// The one layout for a large set of shown nodes (spreadLayout in atlas-spread.js), off the main
// thread: the map shows the nodes at their map spots meanwhile and eases into the answer.
import { spreadLayout } from './atlas-spread.js';

self.onmessage = (e) => {
    const { key, x, y, weight, type, shown, refK, cfg } = e.data;
    const nodes = Array.from(x, (_, i) => ({ x: x[i], y: y[i], weight: weight[i], type: type[i] }));
    // The page's marks (spreadConfig): the worker's own ATLAS is the desktop's, even on a phone.
    const { xy, zoom } = spreadLayout(nodes, shown, refK, cfg);
    self.postMessage({ key, xy, zoom }, [xy.buffer]);
};
