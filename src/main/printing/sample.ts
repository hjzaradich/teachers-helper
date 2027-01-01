import { html, lines } from './html';
import type { PrintDoc } from './printer';

/** Two pages with every building block. Printed by the end-to-end tests, and an example of how to use them. */
export function samplePrintDoc(): PrintDoc {
  const typed = 'Café & <b>';
  const steps = ['Put 5 mL of starch solution in each tube.', typed, 'Start the timer, and write down the color every 30 seconds.'];
  const materials = [
    ['Test tubes', '24', 'Rinse and dry'],
    ['Starch solution, 1%', '150 mL', 'Make fresh on the day. '.repeat(8)],
  ];
  return {
    title: 'Sample',
    body: html`
      <p class="notice">Draft, not yet verified by you.</p>
      <h1>Sample page</h1>
      <p>Name: ____________________</p>
      <h2>Steps</h2>
      <ol class="steps">${steps.map((step) => html`<li>${step}</li>`)}</ol>
      <h2>To get ready</h2>
      <ul class="ticks"><li>Label the tubes</li><li>${'Check the eyewash station. '.repeat(6)}</li></ul>
      <table>
        <thead><tr><th>Done</th><th>Material</th><th>Amount</th><th>Note</th></tr></thead>
        <tbody>${materials.map(
          ([name, amount, note]) =>
            html`<tr><td><span class="tick"></span></td><td>${name}</td><td>${amount}</td><td>${note}</td></tr>`,
        )}</tbody>
      </table>
      <h2>Results</h2>
      <table class="fill">
        <thead><tr><th>Temperature (°C)</th><th>Time (s)</th><th>Color</th></tr></thead>
        <tbody>${[5, 20, 37].map((degrees) => html`<tr><td>${degrees}</td><td></td><td></td></tr>`)}</tbody>
      </table>
      <h2>What do you think happened?</h2>
      ${lines(4)}
      <h2>Draw what you saw</h2>
      <div class="draw"></div>
      <p>The end.</p>`,
  };
}
