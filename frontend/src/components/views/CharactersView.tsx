import React, { useRef, useState } from "react";
import {
  Check,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { CharacterProfile, MediaAsset } from "../../types";
import { resolveMediaUrl } from "../../api/client";

interface CharactersViewProps {
  characters: CharacterProfile[];
  assets: MediaAsset[];
  onUploadImage: (file: File) => Promise<MediaAsset>;
  onCreateCharacter: (payload: {
    name: string;
    description: string;
    style_notes: string;
    reference_asset_ids: string[];
  }) => Promise<CharacterProfile>;
  onUpdateCharacter: (
    id: string,
    payload: {
      name: string;
      description: string;
      style_notes: string;
      reference_asset_ids: string[];
    }
  ) => Promise<CharacterProfile>;
  onDeleteCharacter: (id: string) => Promise<void>;
  onUseCharacterInStudio: (character: CharacterProfile) => void;
}

export const CharactersView: React.FC<CharactersViewProps> = ({
  characters,
  assets,
  onUploadImage,
  onCreateCharacter,
  onUpdateCharacter,
  onDeleteCharacter,
  onUseCharacterInStudio,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [styleNotes, setStyleNotes] = useState("");
  const [selectedAssets, setSelectedAssets] = useState<MediaAsset[]>([]);
  const [showAssetPicker, setShowAssetPicker] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const imageAssets = assets.filter((a) => a.kind === "image");

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setDescription("");
    setStyleNotes("");
    setSelectedAssets([]);
    setError(null);
  };

  const startEdit = (c: CharacterProfile) => {
    setEditingId(c.id);
    setName(c.name);
    setDescription(c.description);
    setStyleNotes(c.style_notes);
    setSelectedAssets(c.reference_assets);
    setError(null);
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const slotsLeft = Math.max(0, 3 - selectedAssets.length);
    if (slotsLeft === 0) {
      setError("Each character supports up to 3 subject reference images.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const uploaded: MediaAsset[] = [];
      for (const file of Array.from(files).slice(0, slotsLeft)) {
        const a = await onUploadImage(file);
        uploaded.push(a);
      }
      setSelectedAssets((prev) => [...prev, ...uploaded].slice(0, 3));
    } catch (err: any) {
      setError(err?.message || "Image upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError("Character name must be at least 2 characters.");
      return;
    }
    if (selectedAssets.length === 0) {
      setError("Upload or pick at least 1 reference image (up to 3 supported).");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        style_notes: styleNotes.trim(),
        reference_asset_ids: selectedAssets.map((a) => a.id),
      };
      if (editingId) {
        await onUpdateCharacter(editingId, payload);
      } else {
        await onCreateCharacter(payload);
      }
      resetForm();
    } catch (err: any) {
      setError(err?.message || "Could not save character profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-white/[0.06] pb-6 space-y-1.5">
        <div className="inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-[11px] font-medium text-violet-300">
          <Users className="h-3.5 w-3.5" />
          <span>Character Consistency</span>
        </div>
        <h1 className="font-display text-2xl font-bold text-white">Character Profiles</h1>
        <p className="text-xs text-zinc-400">
          Save reusable character profiles with up to 3 subject reference images and appearance notes to maintain visual consistency across scenes in Veo 3.1.
        </p>
      </div>

      {/* Create / Edit Character Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-white/[0.08] bg-[#0b0e16] p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-white">
            {editingId ? "Edit Character Profile" : "New Character Profile"}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-zinc-400 hover:text-white"
            >
              Cancel Edit
            </button>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-300">Character Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Commander Lyra Vance"
                maxLength={80}
                className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-300">
                Appearance & Wardrobe Notes <span className="text-zinc-500">(injected for consistency)</span>
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short silver bob haircut, weathered charcoal flight jacket with copper collar patch, calm expression..."
                maxLength={500}
                className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-300">
                Lighting / Visual Notes <span className="text-zinc-500">(optional)</span>
              </label>
              <input
                type="text"
                value={styleNotes}
                onChange={(e) => setStyleNotes(e.target.value)}
                placeholder="Warm tungsten key light, 50mm anamorphic shallow depth"
                maxLength={300}
                className="w-full rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300">
                Subject Reference Images ({selectedAssets.length} / 3)
              </span>
              <div className="flex items-center gap-2">
                {imageAssets.length > 0 && selectedAssets.length < 3 && (
                  <button
                    type="button"
                    onClick={() => setShowAssetPicker(true)}
                    className="text-[11px] font-medium text-blue-400 hover:text-blue-300"
                  >
                    Pick from Assets
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {selectedAssets.map((a, idx) => (
                <div
                  key={`${a.id}-${idx}`}
                  className="relative overflow-hidden rounded-xl border border-white/15 bg-black"
                >
                  <img
                    src={resolveMediaUrl(a.thumbnail_url || a.file_url, a.media_token)}
                    alt={a.original_name}
                    className="h-28 w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedAssets((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="absolute right-1.5 top-1.5 rounded-lg bg-black/75 p-1 text-rose-300 hover:bg-rose-600 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}

              {selectedAssets.length < 3 && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  className="flex h-28 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-2 text-center hover:border-violet-500/50 hover:bg-violet-500/5"
                >
                  {uploading ? (
                    <Loader2 className="h-5 w-5 animate-spin text-violet-400" />
                  ) : (
                    <ImagePlus className="h-5 w-5 text-zinc-400" />
                  )}
                  <span className="text-[11px] text-zinc-300">Add Image</span>
                </button>
              )}
            </div>

            <input
              ref={fileRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                handleUploadFiles(e.target.files);
                e.target.value = "";
              }}
            />

            <div className="pt-2">
              <button
                type="submit"
                disabled={saving}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-5 py-2.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                <span>{editingId ? "Update Character" : "Save Character Profile"}</span>
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Saved Characters Grid */}
      {characters.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 py-12 text-center text-xs text-zinc-500">
          No character profiles saved yet. Create one above to reuse consistent subjects across scenes.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {characters.map((char) => (
            <article
              key={char.id}
              className="flex flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0b0e16]"
            >
              <div>
                <div className="grid grid-cols-3 gap-1 bg-black p-1">
                  {[0, 1, 2].map((slot) => {
                    const asset = char.reference_assets[slot];
                    return (
                      <div key={slot} className="h-24 overflow-hidden rounded-lg bg-[#0e111a]">
                        {asset ? (
                          <img
                            src={resolveMediaUrl(asset.thumbnail_url || asset.file_url, asset.media_token)}
                            alt={char.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-[10px] text-zinc-600">
                            Empty
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="space-y-1.5 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 text-violet-400" />
                      {char.name}
                    </h3>
                    <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                      {char.reference_assets.length}/3 refs
                    </span>
                  </div>
                  <p className="line-clamp-2 text-xs text-zinc-300">
                    {char.description || "No appearance notes provided."}
                  </p>
                  {char.style_notes && (
                    <p className="text-[11px] text-zinc-500">{char.style_notes}</p>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-3">
                <button
                  type="button"
                  onClick={() => onUseCharacterInStudio(char)}
                  className="flex items-center gap-1.5 rounded-lg bg-violet-500/15 px-3 py-1.5 text-xs font-semibold text-violet-300 hover:bg-violet-500/25 hover:text-white"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Use in Studio</span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => startEdit(char)}
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteCharacter(char.id)}
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Asset Picker Modal */}
      {showAssetPicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-white/15 bg-[#0c0f18] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-display text-sm font-semibold text-white">
                Select Reference Image ({selectedAssets.length}/3)
              </h4>
              <button
                type="button"
                onClick={() => setShowAssetPicker(false)}
                className="rounded-lg p-1 text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid max-h-80 grid-cols-3 gap-3 overflow-y-auto">
              {imageAssets.map((a) => {
                const already = selectedAssets.some((s) => s.id === a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    disabled={already || selectedAssets.length >= 3}
                    onClick={() => {
                      setSelectedAssets((prev) => [...prev, a].slice(0, 3));
                      setShowAssetPicker(false);
                    }}
                    className="overflow-hidden rounded-xl border border-white/10 bg-black text-left hover:border-violet-500 disabled:opacity-40"
                  >
                    <img
                      src={resolveMediaUrl(a.thumbnail_url || a.file_url, a.media_token)}
                      alt={a.original_name}
                      className="h-24 w-full object-cover"
                    />
                    <div className="truncate px-2 py-1 text-[11px] text-zinc-300">
                      {a.original_name}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

