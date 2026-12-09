import { actions, button, field, h } from './ui.js';

export function avatar(name, url, large = false) {
  const initials = name?.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase() || '?';
  const node = h('span', { class: 'profile-avatar' + (large ? ' profile-avatar-large' : ''), 'aria-hidden': 'true' }, initials);
  if (url) {
    const image = h('img', { src: url, alt: '' });
    image.addEventListener('error', () => { node.textContent = initials; });
    node.replaceChildren(image);
  }
  return node;
}

async function cropPicture(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error('Choose a JPEG, PNG, or WebP image up to 8 MB.');
  }
  const image = await createImageBitmap(file);
  try {
    const side = Math.min(image.width, image.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.min(320, side);
    canvas.getContext('2d').drawImage(image, (image.width - side) / 2, (image.height - side) / 2,
      side, side, 0, 0, canvas.width, canvas.height);
    const picture = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.82));
    if (picture?.type !== 'image/webp' || picture.size > 524288) throw new Error('Image could not be compressed.');
    return picture;
  } finally {
    image.close();
  }
}

export function pictureEditor(name, currentPath, currentUrl) {
  const preview = h('div', {}, avatar(name, currentUrl, true));
  const status = h('p', { class: 'muted mb-0', role: 'status' });
  const input = field('Choose profile picture', 'avatar_file', { type: 'file', accept: '.jpg,.jpeg,.png,.webp' });
  const control = input.querySelector('input');
  let selection;
  let previewUrl;
  const show = url => preview.replaceChildren(avatar(name, url, true));
  const revokePreview = () => { if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = undefined; };
  const remove = button('Remove picture', () => {
    selection = null;
    control.value = '';
    revokePreview();
    show();
    status.textContent = 'The picture will be removed when you save.';
    remove.hidden = true;
  });
  remove.hidden = !currentPath;
  control.addEventListener('change', async () => {
    const file = control.files[0];
    if (!file) return;
    const path = crypto.randomUUID() + '.webp';
    const pending = cropPicture(file);
    selection = { path, pending };
    status.textContent = 'Preparing image preview…';
    try {
      const picture = await pending;
      if (selection?.pending !== pending) return;
      revokePreview();
      previewUrl = URL.createObjectURL(picture);
      show(previewUrl);
      remove.hidden = false;
      status.textContent = 'Preview ready. Save profile to apply it.';
    } catch (error) {
      if (selection?.pending !== pending) return;
      selection = undefined;
      revokePreview();
      show(currentUrl);
      remove.hidden = !currentPath;
      status.textContent = error.message.startsWith('Choose') ? error.message : 'This image could not be opened. Choose another file.';
    }
  });
  return {
    node: h('fieldset', { class: 'stack' }, h('legend', { class: 'fs-6' }, 'Profile picture'),
      actions(preview, input, remove), status),
    setCurrentUrl(url) { currentUrl = url; if (selection === undefined) show(url); },
    dispose() { selection = undefined; revokePreview(); },
    async save(storage, userId) {
      const chosen = selection;
      if (!chosen) return chosen;
      const picture = await chosen.pending;
      const path = userId + '/' + chosen.path;
      const { error } = await storage.upload(path, picture, { upsert: true, contentType: 'image/webp' });
      if (error) throw new Error('Profile picture could not be uploaded. Check that migration 07 is applied, then retry.');
      return path;
    },
  };
}
