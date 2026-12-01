import { createAssetId, hashAssetFiles } from './AssetLibrary.js';
import {
  formatOf,
  isImageFormat,
  isModelFormat,
} from './AssetFactory.js';
import { imageThumbnail, renderThumbnail } from './thumbnail.js';

function countMeshes(root) {
  let count = 0;
  root.traverse((object) => { if (object.isMesh) count += 1; });
  return count;
}

/**
 * Turns dropped files into inventory records.
 *
 * Roblox exports arrive as a bundle (.gltf + .bin + textures, or .obj + .mtl +
 * textures), so files are grouped around their model entry point first and
 * hashed afterwards for duplicate detection.
 */
export class AssetImporter {
  constructor({ library, factory }) {
    this.library = library;
    this.factory = factory;
  }

  collect(fileList) {
    const files = [...fileList]
      .filter((file) => file && file.size > 0)
      .map((file) => {
        const raw = String(file.webkitRelativePath || file.name).replace(/\\/g, '/');
        // Drop the picked folder's own name so relative texture paths survive.
        const path = raw.includes('/') ? raw.split('/').slice(1).join('/') : raw;
        return { file, name: file.name, path, format: formatOf(file.name) };
      });

    const entries = files.filter((file) => isModelFormat(file.name));
    const groups = [];

    if (entries.length) {
      for (const entry of entries) {
        const directory = entry.path.includes('/')
          ? entry.path.slice(0, entry.path.lastIndexOf('/') + 1)
          : '';
        const attached = files.filter((file) => {
          if (file === entry) return false;
          if (entries.length === 1) return true;
          return file.path.startsWith(directory);
        });
        groups.push({
          entry,
          files: [entry, ...attached],
          kind: 'model',
          name: entry.name.replace(/\.[^.]+$/, ''),
        });
      }
      return groups;
    }

    for (const image of files.filter((file) => isImageFormat(file.name))) {
      groups.push({
        entry: image,
        files: [image],
        kind: 'decal',
        name: image.name.replace(/\.[^.]+$/, ''),
      });
    }

    const unsupported = files.filter((file) => !isImageFormat(file.name));
    if (unsupported.length) {
      groups.push({
        error: `Unsupported file${unsupported.length > 1 ? 's' : ''}: ${unsupported.map((file) => file.name).join(', ')}. Use .glb, .gltf, .obj or an image.`,
      });
    }
    return groups;
  }

  /**
   * Builds a record, renders its thumbnail and reports inventory conflicts.
   * `options` lets an overwrite keep the existing id/name.
   */
  async prepare(group, options = {}) {
    const files = group.files.map((file) => ({
      name: file.name,
      path: file.path,
      type: file.file.type || '',
      blob: file.file,
    }));
    const hash = await hashAssetFiles(files);
    const id = options.id || createAssetId();
    const baseName = String(options.name || group.name || 'Asset').trim() || 'Asset';

    const record = {
      id,
      name: options.name ? baseName : this.library.uniqueName(baseName),
      kind: group.kind,
      format: group.entry.format,
      entry: group.entry.path,
      files,
      hash,
      thumbnail: '',
      pieces: files.length,
      size: files.reduce((total, file) => total + file.blob.size, 0),
      createdAt: options.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    };

    try {
      if (record.kind === 'decal') {
        record.thumbnail = await imageThumbnail(record.files[0].blob);
        record.pieces = 1;
      } else {
        const template = await this.factory.getTemplate(record);
        record.thumbnail = renderThumbnail(template.root);
        record.pieces = countMeshes(template.root);
      }
    } catch (error) {
      return {
        record,
        error: error instanceof Error ? error.message : String(error),
        hashMatch: null,
        nameMatch: null,
        baseName,
      };
    }

    return {
      record,
      error: null,
      baseName,
      hashMatch: this.library.byHash(hash),
      nameMatch: this.library.byName(baseName),
    };
  }
}
