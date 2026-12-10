import { enterCollection } from './collection-session.js';

// Chart.js loads when a chart is first drawn (chart-renderer.js), not here.
void enterCollection(async () => {
    await import('./app.js');
});
