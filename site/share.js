let activeToast;
function toast(message) {
  activeToast?.remove?.();
  const node = document.createElement('div');
  node.textContent = message;
  node.className = 'toast';
  node.setAttribute('role', 'status');
  document.body.append(node);
  activeToast = node;
  setTimeout(() => node.remove(), 2200);
}
const absoluteUrl = (value) => new URL(value, window.location.origin).href;

// Confirm on the button itself as well as in the toast.
async function copyText(value, button, message) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    toast('Couldn’t copy. Please try again.');
    return;
  }
  button.classList?.add('is-done');
  setTimeout(() => button.classList?.remove('is-done'), 1800);
  toast(message);
}

document.addEventListener('click', async (event) => {
  const share = event.target.closest('.share');
  const copyWhatsApp = event.target.closest('.copy-whatsapp');
  const copy = event.target.closest('.copy-link');
  if (share) {
    const data = { title: share.dataset.shareTitle, text: share.dataset.shareText, url: absoluteUrl(share.dataset.shareUrl) };
    if (share.dataset.shareChannel === 'whatsapp') {
      const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(data.text)}`;
      window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    if (navigator.share) await navigator.share(data).catch(() => {});
    else await copyText(data.url, share, 'Link copied.');
  }
  if (copyWhatsApp) await copyText(copyWhatsApp.dataset.copyWhatsapp, copyWhatsApp, 'WhatsApp message copied.');
  if (copy) await copyText(absoluteUrl(copy.dataset.copyUrl), copy, 'Link copied.');
});
