const views = {
  insights: {
    title: 'Is this a usual month?',
    detail: 'Compare food, transport or shopping with your own monthly average. See where this month is heading while there’s still time to adjust.',
    alt: 'Food averaged $531 a month in the sample ledger. A bar chart compares June through November.'
  },
  month: {
    title: 'What did you actually spend?',
    detail: 'A dinner bill looks different once everyone pays you back. Month shows what went out, what came back and how much of the bill was yours.',
    alt: 'November spending after paybacks in the demo ledger.'
  },
  accounts: {
    title: 'Do your balances add up?',
    detail: 'Check your wallet and bank balances against your last count. See what changed since then and when you last checked.',
    alt: 'Sample account balances with the dates and amounts of the last balance count.'
  }
};

const choices = document.querySelector('.choices');
choices.hidden = false;
choices.addEventListener('click', event => {
  const button = event.target.closest('button[data-view]');
  if (!button) return;
  const key = button.dataset.view;
  const view = views[key];
  for (const option of choices.querySelectorAll('button')) {
    option.setAttribute('aria-pressed', String(option === button));
  }
  document.querySelector('picture source').srcset = 'img/' + key + '-390.png';
  const shot = document.getElementById('shot');
  shot.alt = view.alt;
  shot.src = 'img/' + key + '-880.png';
  document.getElementById('caption').textContent = view.title;
  document.getElementById('detail').textContent = view.detail;
});
