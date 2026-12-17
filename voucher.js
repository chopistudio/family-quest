// The database claim is the source of truth. The short code helps a parent
// distinguish two tickets for the same prize without exposing the whole ID.
function voucherCode(claim) {
  return 'FQ-' + String(claim.id).replaceAll('-', '').slice(0, 10).toUpperCase();
}

function pendingVouchers() {
  if (session?.role !== 'kid') return [];
  return appData.claimedRewards.filter(c => c.kidId === session.userId && c.status === 'claimed');
}

function refreshVouchers() {
  const pending = pendingVouchers();
  const button = document.getElementById('my-vouchers');
  button.hidden = !pending.length;
  button.textContent = `🎟️ My Vouchers (${pending.length})`;
  if (document.getElementById('voucher-list')) {
    if (pending.length) renderVoucherList(pending);
    else closeModal();
  }
  const ticket = document.getElementById('reward-ticket');
  if (!ticket || pending.some(c => c.id === ticket.dataset.claimId)) return;
  const claim = appData.claimedRewards.find(c => c.id === ticket.dataset.claimId && c.kidId === session.userId);
  const status = claim?.status === 'fulfilled' ? 'Used' :
    claim?.status === 'refunded' ? 'Refunded' : 'No longer available';
  openModal('Voucher status', `<p class="text-center text-xl font-bold text-violet-900" role="status">${status}</p>
    <p class="text-center text-slate-600">This voucher is no longer active.</p>
    <button type="button" class="voucher-done" onclick="closeModal()">Done</button>`);
}

function openMyVouchers() {
  const pending = pendingVouchers();
  if (!pending.length) return;
  openModal('My Vouchers', '<div id="voucher-list" class="space-y-3"></div>');
  renderVoucherList(pending);
}

function renderVoucherList(pending) {
  const list = document.getElementById('voucher-list');
  list.replaceChildren(...pending.map(claim => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'flex items-center gap-3 text-left w-full rounded-2xl bg-amber-50 border border-amber-200 p-3 hover:bg-amber-100';
    button.innerHTML = `<span class="text-3xl">${escapeHtml(claim.rewardIcon)}</span>
      <span class="min-w-0 flex-1 break-words"><strong class="block text-violet-950">${escapeHtml(claim.rewardTitle)}</strong>
      <span class="text-xs text-slate-600">${escapeHtml(claim.claimedAt)} · ${escapeHtml(voucherCode(claim))}</span></span>
      <span aria-hidden="true">›</span>`;
    button.onclick = () => openRewardVoucher(claim.id);
    return button;
  }));
}

function openRewardVoucher(id) {
  const claim = pendingVouchers().find(c => c.id === id);
  if (!claim) return;
  openModal('Reward voucher', `
    <div id="reward-ticket" role="dialog" aria-modal="true" aria-label="Reward voucher">
      <img alt="">
      <button type="button" class="voucher-done" onclick="closeModal()">Done</button>
      <a class="voucher-save">↓ &nbsp; Save image</a>
    </div>`);
  const ticket = document.getElementById('reward-ticket');
  ticket.dataset.claimId = id;
  const image = ticket.querySelector('img');
  const save = ticket.querySelector('a');
  const code = voucherCode(claim);
  image.alt = `${claim.rewardTitle} for ${claim.kidName}. Redeemed for ${claim.cost} stars on ${formatVoucherTimestamp(claim.createdAt)}. ${code}. Show this voucher to your parent.`;
  save.download = code + '.png';
  // Draw immediately with the reward icon, even if artwork or fonts are offline.
  const draw = art => {
    if (!ticket.isConnected) return;
    image.src = save.href = voucherImage(claim, art);
  };
  draw();
  if (claim.rewardIcon === '🎮') {
    const art = new Image();
    art.onload = () => draw(art);
    art.src = 'voucher-controller.png';
  }
  ticket.querySelector('button').focus();
}

// Use one high-resolution PNG for both the on-screen ticket and the download.
function voucherImage(claim, art) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = (size, weight = 600) => `${weight} ${size}px Fredoka, Inter, sans-serif`;
  function wrap(value, size) {
    ctx.font = font(size);
    const lines = [];
    let line = '';
    for (const word of value.trim().split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > 306) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    return [...lines, line];
  }
  let size = 34;
  let lines = wrap(claim.rewardTitle, size);
  while (lines.length > 2 && size > 20) lines = wrap(claim.rewardTitle, size -= 2);
  const badge = 201 + lines.length * (size + 2);
  const seam = badge + 37;
  const height = seam + 147;
  canvas.width = 1080;
  canvas.height = height * 3;
  ctx.scale(3, 3);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  function text(label, y, px, color = '#5b165c', weight = 600) {
    ctx.fillStyle = color;
    ctx.font = font(px, weight);
    ctx.fillText(label, 180, y, 306);
  }
  function box(x, y, w, h, radius, color) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fillStyle = color;
    ctx.fill();
  }
  box(0, 0, 360, height, 29, '#fffbef');
  for (const inset of [7, 11]) {
    ctx.beginPath();
    ctx.roundRect(inset, inset, 360 - inset * 2, height - inset * 2, 29 - inset);
    ctx.strokeStyle = '#e9a527';
    ctx.lineWidth = inset === 7 ? 2 : 0.8;
    ctx.stroke();
  }
  const glow = ctx.createRadialGradient(180, 98, 5, 180, 98, 121);
  glow.addColorStop(0, '#ffdf87');
  glow.addColorStop(1, '#fff5c200');
  box(20, 18, 320, 180, 20, glow);
  text('★   F A M I L Y Q U E S T   ★', 34, 14);
  if (art) ctx.drawImage(art, 76, 49, 208, 104);
  else {
    text('✦                       ✦', 100, 23, '#e8a317');
    text(claim.rewardIcon, 103, 78);
  }
  text('Reward voucher', 173, 18, '#893580');
  lines.forEach((line, i) => text(line, 205 + i * (size + 2), size));
  box(77, badge - 15, 206, 30, 15, '#d5f7e2');
  text(`✓  Redeemed · ${claim.cost} stars`, badge, 15, '#136644');
  ctx.beginPath();
  ctx.moveTo(22, seam);
  ctx.lineTo(338, seam);
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = '#ac72a4';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.setLineDash([]);
  for (const x of [0, 360]) {
    ctx.beginPath();
    ctx.arc(x, seam, 15, 0, Math.PI * 2);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fill();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.strokeStyle = '#e9a527';
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }
  text('For ' + claim.kidName, seam + 25, 22);
  text(formatVoucherTimestamp(claim.createdAt), seam + 49, 14, '#644363', 500);
  text(voucherCode(claim), seam + 72, 13, '#81477d');
  text('Show this voucher to your parent.', seam + 97, 15);
  text('Check Parent Hub before use', seam + 117, 12, '#775775', 500);
  return canvas.toDataURL('image/png');
}
