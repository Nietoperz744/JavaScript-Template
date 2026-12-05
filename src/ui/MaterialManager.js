import { BUILTIN_MATERIALS, createMaterialVariantId, createTextureId, guessBaseMaterial, groupMaterialFiles } from '../world/materials.js';
import { fetchRobloxImage, fetchRobloxMaterialMaps, parseMaterialIdLines } from '../world/robloxAssets.js';
import { measureImage } from '../assets/texturePipeline.js';
import { ensureBlob } from '../assets/repoLibrary.js';
import { parseRobloxModel, readRobloxMaterials, readRobloxTextures } from '../world/rbxFile.js';

const MAP_SLOTS = [
  ['color', 'ColorMap', 'Colour map'],
  ['normal', 'NormalMap', 'Normal map'],
  ['roughness', 'RoughnessMap', 'Roughness map'],
  ['metalness', 'MetalnessMap', 'Metalness map'],
];

/**
 * Roblox Studio's Material Manager, ported to the browser.
 * Left: every material variant (built-ins plus customs). Right: live material
 * ball, BaseMaterial, texture map slots and StudsPerTile for smart wrapping.
 */
export class MaterialManager {
  constructor({ registry, thumbnails, onChange }) {
    this.registry = registry;
    this.thumbnails = thumbnails;
    this.onChange = onChange ?? (() => {});
    this.selectedId = null;
    this.draft = null;
    this.saveTimer = null;
    this.mapInput = null;
    this.mapSlot = null;

    this.element = document.createElement('div');
    this.element.className = 'material-dialog';
    this.element.hidden = true;
    this.element.innerHTML = `
      <div class="material-dialog-card" role="dialog" aria-label="Material Manager">
        <header class="panel-header">
          <span>MATERIAL MANAGER</span>
          <span class="material-dialog-count"></span>
          <button class="material-dialog-close" type="button" title="Close">✕</button>
        </header>
        <div class="material-dialog-toolbar">
          <button class="material-btn primary" data-mat="add" type="button">ADD VARIANT</button>
          <button class="material-btn" data-mat="duplicate" type="button">DUPLICATE</button>
          <span class="material-toolbar-gap"></span>
          <button class="material-btn" data-mat="import-folder" type="button">IMPORT FOLDER</button>
          <button class="material-btn" data-mat="import-files" type="button">IMPORT FILES</button>
          <span class="material-dialog-status" hidden></span>
        </div>
        <div class="material-roblox">
          <div class="material-roblox-head">
            <span>ROBLOX IMPORT</span>
            <button class="material-btn" data-mat="roblox-file" type="button">OPEN .RBXM / .RBXMX</button>
            <button class="material-btn primary" data-mat="roblox-pull" type="button">PULL FROM IDS</button>
          </div>
          <textarea class="material-roblox-ids" rows="2" spellcheck="false" placeholder="One material per line — Brick: 123, 456, 789, 111&#10;A texture-pack id expands to all four maps on its own."></textarea>
          <span class="material-roblox-status" hidden></span>
        </div>
        <div class="material-dialog-body">
          <div class="material-list" role="listbox" aria-label="Materials"></div>
          <div class="material-detail"></div>
        </div>
        <footer class="material-dialog-footer">
          <span class="material-hint">BaseMaterial supplies any map you do not override. StudsPerTile controls how densely the texture wraps, so stretched parts keep the same texel density.</span>
        </footer>
      </div>
    `;

    this.dialogCard = this.element.querySelector('.material-dialog-card');
    this.list = this.element.querySelector('.material-list');
    this.detail = this.element.querySelector('.material-detail');
    this.count = this.element.querySelector('.material-dialog-count');
    this.status = this.element.querySelector('.material-dialog-status');
    this.setupRobloxImport();

    this.folderInput = document.createElement('input');
    this.folderInput.type = 'file';
    this.folderInput.multiple = true;
    this.folderInput.webkitdirectory = true;
    this.folderInput.className = 'material-file-input';

    this.filesInput = document.createElement('input');
    this.filesInput.type = 'file';
    this.filesInput.accept = 'image/png,image/jpeg,image/webp';
    this.filesInput.multiple = true;
    this.filesInput.className = 'material-file-input';

    this.mapFileInput = document.createElement('input');
    this.mapFileInput.type = 'file';
    this.mapFileInput.accept = 'image/png,image/jpeg,image/webp';
    this.mapFileInput.className = 'material-file-input';

    this.element.append(this.folderInput, this.filesInput, this.mapFileInput);
    this.bind();
  }

  mount(container) {
    container.append(this.element);
  }

  bind() {
    this.element.querySelector('.material-dialog-close').addEventListener('click', () => this.close());
    this.element.addEventListener('pointerdown', (event) => {
      if (event.target === this.element) this.close();
    });
    this.dialogCard.addEventListener('closed', () => this.close());
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.element.hidden) {
        event.stopPropagation();
        this.close();
      }
    }, true);

    this.list.addEventListener('click', (event) => {
      const row = event.target.closest('.material-list-row');
      if (!row) return;
      this.select(row.dataset.materialId);
    });

    this.element.addEventListener('click', (event) => {
      const action = event.target.closest('[data-mat]')?.dataset.mat;
      if (!action) return;
      if (action === 'add') this.addVariant();
      else if (action === 'duplicate') this.duplicateVariant();
      else if (action === 'import-folder') this.folderInput.click();
      else if (action === 'import-files') this.filesInput.click();
      else if (action === 'roblox-file') this.robloxFileInput?.click();
      else if (action === 'roblox-pull') this.pullFromRoblox();
      else if (action === 'delete') this.deleteVariant();
    });

    this.folderInput.addEventListener('change', () => {
      const files = Array.from(this.folderInput.files ?? []);
      // Release the browser's FileList immediately; keep only the selected File references.
      this.folderInput.value = '';
      this.importFiles(files);
    });
    this.filesInput.addEventListener('change', () => {
      const files = Array.from(this.filesInput.files ?? []);
      this.filesInput.value = '';
      this.importFiles(files);
    });
    this.mapFileInput.addEventListener('change', () => {
      const file = this.mapFileInput.files?.[0];
      if (file && this.draft && this.mapSlot) this.setMap(this.mapSlot, file);
      this.mapFileInput.value = '';
    });
  }

  /* ------------------------------------------------------------------ */

  open(selectedId = null) {
    this.element.hidden = false;
    if (selectedId) this.selectedId = selectedId;
    this.renderList();
    this.select(this.selectedId ?? this.registry.list()[0]?.id ?? 'Plastic');
  }

  close() {
    this.flushDraft();
    this.element.hidden = true;
  }

  get isOpen() {
    return !this.element.hidden;
  }

  setStatus(text) {
    if (!text) {
      this.status.hidden = true;
      this.status.textContent = '';
      return;
    }
    this.status.hidden = false;
    this.status.textContent = text;
  }

  renderList() {
    const materials = this.registry.list();
    this.count.textContent = `${materials.length} MATERIALS`;
    const rows = materials.map((material) => {
      const row = document.createElement('div');
      row.className = 'material-list-row';
      row.dataset.materialId = material.id;
      row.setAttribute('role', 'option');
      if (material.id === this.selectedId) row.classList.add('active');
      row.innerHTML = `
        <img class="material-list-thumb" alt="">
        <span class="material-list-body">
          <span class="material-list-name"></span>
          <span class="material-list-tag"></span>
        </span>
      `;
      row.querySelector('.material-list-name').textContent = material.name;
      row.querySelector('.material-list-tag').textContent = material.builtIn ? 'BUILT-IN' : `CUSTOM · ${material.baseMaterial ?? 'Plastic'}`;
      if (!material.builtIn) row.classList.add('custom');
      return row;
    });
    this.thumbObserver?.disconnect();
    this.list.replaceChildren(...rows);

    // Only decode/render thumbnails that are actually visible. Importing a
    // folder with hundreds of maps must not create hundreds of WebGL jobs.
    if (typeof IntersectionObserver !== 'undefined') {
      this.thumbObserver = new IntersectionObserver((entries, observer) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          const id = entry.target.closest('.material-list-row')?.dataset.materialId;
          if (id) this.paintThumb(entry.target, id, 40);
        }
      }, { root: this.list, rootMargin: '120px' });
      this.list.querySelectorAll('.material-list-thumb').forEach((img) => this.thumbObserver.observe(img));
    } else {
      rows.forEach((row) => {
        const img = row.querySelector('.material-list-thumb');
        this.paintThumb(img, row.dataset.materialId, 40);
      });
    }
  }

  paintThumb(img, id, size = 40) {
    img.dataset.materialId = id;
    img.src = '';
    this.thumbnails.thumbnail(id, size).then((url) => {
      if (img.dataset.materialId === id) img.src = url;
    }).catch(() => {});
  }

  select(id) {
    this.flushDraft();
    const material = this.registry.get(id);
    if (!material) return;
    this.selectedId = id;
    this.list.querySelectorAll('.material-list-row').forEach((row) => {
      row.classList.toggle('active', row.dataset.materialId === id);
    });
    this.draft = this.registry.isCustom(id) ? this.cloneCustom(material) : null;
    this.renderDetail(material);
  }

  cloneCustom(material) {
    const maps = {};
    for (const [slot] of MAP_SLOTS) {
      if (material.maps?.[slot]) maps[slot] = { ...material.maps[slot] };
    }
    return {
      id: material.id,
      name: material.name,
      baseMaterial: material.baseMaterial ?? 'Plastic',
      studsPerTileU: Number(material.studsPerTileU) || 3,
      studsPerTileV: Number(material.studsPerTileV) || 3,
      maps,
      createdAt: material.createdAt,
    };
  }

  renderDetail(material) {
    const builtIn = !this.registry.isCustom(material.id);
    const materialKey = builtIn ? material.name : material.id;
    this.detail.replaceChildren();
    if (builtIn) {
      this.detail.innerHTML = `
        <div class="material-preview"><img class="material-preview-image" alt=""></div>
        <div class="material-detail-fields">
          <div class="material-readonly-name"></div>
          <p class="material-readonly-hint">Built-in material · read only. Duplicate it to create an editable MaterialVariant.</p>
          <div class="material-detail-actions">
            <button class="material-btn primary" data-mat="duplicate" type="button">DUPLICATE TO CUSTOMISE</button>
          </div>
        </div>
      `;
      this.detail.querySelector('.material-readonly-name').textContent = material.name;
      this.paintPreview(materialKey);
      return;
    }

    this.detail.innerHTML = `
      <div class="material-preview">
        <img class="material-preview-image" alt="">
        <span class="material-preview-label">PREVIEW</span>
      </div>
      <div class="material-detail-fields">
        <label class="material-field">
          <span>Name</span>
          <input class="material-name-input" type="text" spellcheck="false">
        </label>
        <label class="material-field">
          <span>BaseMaterial</span>
          <select class="material-base-select"></select>
        </label>
        <div class="material-field material-field-split">
          <label><span>StudsPerTileU</span><input class="material-studs-u" type="number" min="0.25" max="64" step="0.25"></label>
          <label><span>StudsPerTileV</span><input class="material-studs-v" type="number" min="0.25" max="64" step="0.25"></label>
        </div>
        <div class="material-maps"></div>
        <div class="material-detail-actions">
          <button class="material-btn danger" data-mat="delete" type="button">DELETE VARIANT</button>
        </div>
      </div>
    `;

    const nameInput = this.detail.querySelector('.material-name-input');
    const baseSelect = this.detail.querySelector('.material-base-select');
    const studsU = this.detail.querySelector('.material-studs-u');
    const studsV = this.detail.querySelector('.material-studs-v');
    nameInput.value = this.draft.name;
    for (const definition of BUILTIN_MATERIALS) {
      const option = document.createElement('option');
      option.value = definition.name;
      option.textContent = definition.name;
      baseSelect.appendChild(option);
    }
    baseSelect.value = this.draft.baseMaterial;
    studsU.value = String(this.draft.studsPerTileU);
    studsV.value = String(this.draft.studsPerTileV);

    nameInput.addEventListener('input', () => {
      this.draft.name = nameInput.value;
      this.scheduleSave();
    });
    baseSelect.addEventListener('change', () => {
      this.draft.baseMaterial = baseSelect.value;
      this.scheduleSave();
    });
    studsU.addEventListener('input', () => {
      this.draft.studsPerTileU = Math.max(0.25, Number(studsU.value) || 3);
      this.scheduleSave();
    });
    studsV.addEventListener('input', () => {
      this.draft.studsPerTileV = Math.max(0.25, Number(studsV.value) || 3);
      this.scheduleSave();
    });

    const mapsHost = this.detail.querySelector('.material-maps');
    for (const [slot, label] of MAP_SLOTS) {
      const row = document.createElement('div');
      row.className = 'material-map-row';
      row.dataset.slot = slot;
      row.innerHTML = `
        <img class="material-map-thumb" alt="">
        <span class="material-map-body">
          <span class="material-map-label">${label}</span>
          <span class="material-map-name">Base material</span>
        </span>
        <button class="material-btn" data-map-action="choose" type="button">CHOOSE</button>
        <button class="material-btn" data-map-action="clear" type="button">CLEAR</button>
      `;
      row.querySelector('[data-map-action="choose"]').addEventListener('click', () => {
        this.mapSlot = slot;
        this.mapFileInput.click();
      });
      row.querySelector('[data-map-action="clear"]').addEventListener('click', () => {
        delete this.draft.maps[slot];
        this.scheduleSave(true);
      });
      mapsHost.appendChild(row);
      this.refreshMapRow(row, slot);
    }

    this.paintPreview(materialKey);
  }

  refreshMapRow(row, slot) {
    const map = this.draft?.maps?.[slot];
    const name = row.querySelector('.material-map-name');
    const thumb = row.querySelector('.material-map-thumb');
    row.classList.toggle('has-map', Boolean(map));
    if (map?.blob || map?.storedAs) {
      const label = map.name ?? 'Custom map';
      name.textContent = label;
      thumb.classList.add('filled');
      // Repo maps are downloaded on demand; the row fills in once the bytes arrive.
      ensureBlob(map).then((blob) => {
        if (!blob || this.draft?.maps?.[slot] !== map) return;
        // Roblox's own map assets are often 64×64; showing the source resolution
        // makes a low-resolution map set obvious instead of looking like a bug.
        measureImage(blob).then((size) => {
          if (!size || this.draft?.maps?.[slot] !== map) return;
          const largest = Math.max(size.width, size.height);
          const quality = largest < 512 ? ' · LOW RES' : '';
          name.textContent = `${label} · ${size.width}×${size.height}${quality}`;
          row.title = `${label} — source ${size.width}×${size.height}px`;
        }).catch(() => {});
        const url = URL.createObjectURL(blob);
        thumb.src = url;
        thumb.onload = () => URL.revokeObjectURL(url);
      }).catch(() => {});
    } else {
      name.textContent = 'Base material';
      thumb.removeAttribute('src');
      thumb.classList.remove('filled');
    }
  }

  setMap(slot, file) {
    if (!this.draft) return;
    this.draft.maps[slot] = {
      blob: file,
      name: file.name,
      token: `${file.name}:${file.size}:${Date.now()}`,
    };
    const row = this.detail.querySelector(`.material-map-row[data-slot="${slot}"]`);
    if (row) this.refreshMapRow(row, slot);
    this.scheduleSave(true);
  }

  scheduleSave(immediate = false) {
    if (!this.draft) return;
    clearTimeout(this.saveTimer);
    const run = () => this.flushDraft();
    if (immediate) run();
    else this.saveTimer = setTimeout(run, 320);
  }

  flushDraft() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.draft) return;
    if (!this.registry.get(this.draft.id)) { this.draft = null; return; }
    const record = {
      ...this.draft,
      name: (this.draft.name ?? '').trim() || this.draft.baseMaterial || 'Material',
      maps: { ...this.draft.maps },
    };
    this.draft = this.cloneCustom(record);
    this.registry.saveCustom(record).then(() => {
      this.thumbnails.invalidate(record.id);
      this.renderList();
      this.paintPreview(record.id);
      this.onChange({ id: record.id });
    });
  }

  paintPreview(id) {
    if (!id) return;
    const img = this.detail.querySelector('.material-preview-image');
    if (!img) return;
    img.dataset.materialId = id;
    img.classList.add('loading');
    this.thumbnails.thumbnail(id, 256).then((url) => {
      if (img.dataset.materialId !== id) return;
      img.src = url;
      img.classList.remove('loading');
    }).catch(() => img.classList.remove('loading'));
  }

  uniqueName(base) {
    const used = new Set(this.registry.list().map((material) => material.name.toLowerCase()));
    if (!used.has(base.toLowerCase())) return base;
    let index = 2;
    while (used.has(`${base} ${index}`.toLowerCase())) index += 1;
    return `${base} ${index}`;
  }

  async addVariant(baseMaterial = null) {
    const source = this.registry.get(this.selectedId);
    const base = baseMaterial
      ?? (source && !this.registry.isCustom(source.id) ? source.name : source?.baseMaterial)
      ?? 'Plastic';
    const record = {
      id: createMaterialVariantId(),
      name: this.uniqueName(`${base} Variant`),
      baseMaterial: base,
      studsPerTileU: 3,
      studsPerTileV: 3,
      maps: {},
      createdAt: Date.now(),
    };
    await this.registry.saveCustom(record);
    this.renderList();
    this.select(record.id);
    this.onChange({ id: record.id });
    this.setStatus(`Created ${record.name}`);
  }

  async duplicateVariant() {
    const source = this.registry.get(this.selectedId);
    if (!source) return;
    const record = {
      id: createMaterialVariantId(),
      name: this.uniqueName(`${source.name} Copy`),
      baseMaterial: this.registry.isCustom(source.id) ? source.baseMaterial : source.name,
      studsPerTileU: Number(source.studsPerTileU) || 3,
      studsPerTileV: Number(source.studsPerTileV) || 3,
      maps: {},
      createdAt: Date.now(),
    };
    if (this.registry.isCustom(source.id)) {
      for (const [slot] of MAP_SLOTS) {
        if (source.maps?.[slot]) record.maps[slot] = { ...source.maps[slot] };
      }
    }
    await this.registry.saveCustom(record);
    this.renderList();
    this.select(record.id);
    this.onChange({ id: record.id });
    this.setStatus(`Created ${record.name}`);
  }

  async deleteVariant() {
    const material = this.registry.get(this.selectedId);
    if (!material || !this.registry.isCustom(material.id)) return;
    const name = material.name;
    // Do not let the autosave flush resurrect the record we are deleting.
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.draft = null;
    await this.registry.removeCustom(material.id);
    this.selectedId = 'Plastic';
    this.renderList();
    this.select('Plastic');
    this.onChange({ id: material.id, removed: true });
    this.setStatus(`Deleted ${name}`);
  }

  /* ------------------------------------------------------------------ */
  /* Roblox import (asset ids and .rbxm models)                          */
  /* ------------------------------------------------------------------ */

  setupRobloxImport() {
    this.robloxIds = this.element.querySelector('.material-roblox-ids');
    this.robloxStatus = this.element.querySelector('.material-roblox-status');
    this.robloxFileInput = document.createElement('input');
    this.robloxFileInput.type = 'file';
    this.robloxFileInput.accept = '.rbxm,.rbxmx,.xml';
    this.robloxFileInput.hidden = true;
    this.element.appendChild(this.robloxFileInput);
    this.robloxFileInput.addEventListener('change', () => {
      const file = this.robloxFileInput.files?.[0];
      this.robloxFileInput.value = '';
      if (file) this.importRbxFile(file);
    });
  }

  setRobloxStatus(text) {
    if (!this.robloxStatus) return;
    this.robloxStatus.hidden = !text;
    this.robloxStatus.textContent = text ?? '';
  }

  async pullFromRoblox() {
    const entries = parseMaterialIdLines(this.robloxIds?.value ?? '');
    if (!entries.length) {
      this.setRobloxStatus('Paste one line per material: Brick: 123, 456, 789, 111');
      return;
    }
    const summary = await this.importEntries(entries);
    this.setRobloxStatus(summary);
  }

  async importRbxFile(file) {
    this.setRobloxStatus(`Reading ${file.name}…`);
    let model;
    try {
      model = parseRobloxModel(await file.arrayBuffer());
    } catch (error) {
      this.setRobloxStatus(error.message);
      return;
    }
    const materials = readRobloxMaterials(model.instances);
    const decals = readRobloxTextures(model.instances);
    const errors = [];
    let textures = 0;
    for (let index = 0; index < decals.length; index += 1) {
      const decal = decals[index];
      this.setRobloxStatus(`Downloading image ${index + 1}/${decals.length} · ${decal.name}…`);
      try {
        const image = await fetchRobloxImage(decal.assetId);
        await this.registry.saveTexture({
          id: createTextureId(),
          name: decal.name || `Roblox ${decal.assetId}`,
          blob: image.blob,
          sourceId: String(decal.assetId),
          face: decal.face,
          studsPerTileU: decal.studsPerTileU,
          studsPerTileV: decal.studsPerTileV,
          createdAt: Date.now(),
        });
        textures += 1;
      } catch (error) {
        errors.push(error.message);
      }
    }

    let materialSummary = null;
    if (materials.length) materialSummary = await this.importEntries(materials);
    const parts = [];
    if (materialSummary) parts.push(materialSummary);
    if (textures) parts.push(`${textures} surface image${textures === 1 ? '' : 's'} imported — apply them from a part's Texture row.`);
    if (!materials.length && !decals.length) parts.push('No MaterialVariant, SurfaceAppearance or Texture/Decal instances were found in that file.');
    if (errors.length) parts.push(`${errors.length} asset error(s): ${errors.slice(0, 2).join(' ')}`);
    this.setRobloxStatus(parts.join(' · '));
  }

  async importEntries(entries) {
    let created = 0;
    let mapCount = 0;
    let firstId = null;
    const errors = [];
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      this.setRobloxStatus(`Downloading ${index + 1}/${entries.length} · ${entry.name}…`);
      const result = await fetchRobloxMaterialMaps(entry.ids);
      errors.push(...result.errors);
      const maps = Object.keys(result.maps).length;
      if (!maps) continue;
      const record = {
        id: createMaterialVariantId(),
        name: this.uniqueName(entry.name),
        baseMaterial: entry.baseMaterial ?? guessBaseMaterial(entry.name),
        studsPerTileU: Number(entry.studsPerTileU) || 3,
        studsPerTileV: Number(entry.studsPerTileV) || 3,
        maps: result.maps,
        createdAt: Date.now(),
      };
      await this.registry.saveCustom(record);
      if (!firstId) firstId = record.id;
      created += 1;
      mapCount += maps;
    }
    if (created) {
      this.renderList();
      this.select(firstId);
      this.onChange({ id: firstId });
    }
    const parts = [`Imported ${created} material${created === 1 ? '' : 's'} (${mapCount} map${mapCount === 1 ? '' : 's'})`];
    if (errors.length) parts.push(`${errors.length} asset error(s): ${errors.slice(0, 2).join(' ')}`);
    return parts.join(' · ');
  }

  async importFiles(files) {
    if (!files?.length) return;
    if (this.importingFiles) {
      this.setStatus('An import is already running. Please wait…');
      return;
    }

    this.importingFiles = true;
    try {
      // Ignore unrelated files before parsing. Large Roblox exports can contain
      // thousands of non-texture assets, which should never enter the importer.
      const supported = files.filter((file) =>
        /\.(mtl|png|jpe?g|webp)$/i.test(file.name)
        || file.type === 'image/png'
        || file.type === 'image/jpeg'
        || file.type === 'image/webp'
      );
      if (!supported.length) {
        this.setStatus('No supported files found. Select an .mtl file and its PNG/JPG/WebP textures.');
        return;
      }

      const totalBytes = supported.reduce((sum, file) => sum + (file.size || 0), 0);
      if (supported.length > 3000 || totalBytes > 1024 * 1024 * 1024) {
        this.setStatus(`Folder too large to import safely (${supported.length} files, ${(totalBytes / 1024 / 1024).toFixed(0)} MB). Select only the OBJ/MTL and texture files.`);
        return;
      }

      this.setStatus(`Scanning ${supported.length} files for material maps…`);
      const groups = await groupMaterialFiles(supported);
      if (!groups.length) {
        this.setStatus('No material map sets found. Include the .mtl file and its referenced textures, or name maps like Brick_diff.png.');
        return;
      }

      let firstId = null;
      for (let index = 0; index < groups.length; index += 1) {
        const group = groups[index];
        const record = {
          id: createMaterialVariantId(),
          name: this.uniqueName(group.name),
          baseMaterial: group.baseMaterial,
          studsPerTileU: 3,
          studsPerTileV: 3,
          maps: { ...group.maps },
          createdAt: Date.now(),
        };
        await this.registry.saveCustom(record);
        if (!firstId) firstId = record.id;

        // Yield periodically so large imports don't monopolise the browser's
        // main thread and trigger a tab-level "page unresponsive" failure.
        if (index % 4 === 3) {
          this.setStatus(`Importing materials… ${index + 1}/${groups.length}`);
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }

      this.renderList();
      this.select(firstId);
      this.onChange({ id: firstId });
      this.setStatus(`Imported ${groups.length} material${groups.length === 1 ? '' : 's'} (${supported.length} files scanned)`);
    } catch (error) {
      console.error('[Material Manager] Folder import failed:', error);
      this.setStatus(`Import failed: ${error?.message || 'Unknown error'}. Try importing only the .mtl and texture files.`);
    } finally {
      this.importingFiles = false;
    }
  }
}
