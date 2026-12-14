const button = document.querySelector('#copy');
const label = button.querySelector('span');
const citation = document.querySelector('#bibtex');
const defaultLabel = label.textContent;
let reset;

button.hidden = false;
button.addEventListener('click', async () => {
  clearTimeout(reset);
  label.textContent = defaultLabel;
  try {
    await navigator.clipboard.writeText(citation.textContent);
    label.textContent = '✓ BibTeX';
    reset = setTimeout(() => { label.textContent = defaultLabel; }, 2400);
  } catch {
    // Leave the entry selected for manual copying if clipboard access is denied.
    window.getSelection().selectAllChildren(citation);
  }
});
