/**
 * SettingsPanel (AC-17 声线与试听 / AC-18 自定义人格 UI).
 *
 * A drawer opened from the Home nav that owns everything that used to crowd
 * the bottom bar:
 * - 声音总开关 (AC-13) + 双声线卡片 with instant 试听 (AC-17)
 * - 高级: manual system-voice dropdown overriding the profile (AC-17)
 * - 倾听人格 老友/损友/树洞/自定义, the last one backed by a free-form
 *   description (≤300 chars) persisted by the parent (AC-16/AC-18)
 *
 * Every control applies immediately; persistence lives in useTts (voice) and
 * in Home (persona + description), so a reload restores all of it.
 */

import { useEffect, useState } from 'react';
import { PERSONA_DESC_MAX, PERSONA_LABEL } from '../api/client';
import type { Persona } from '../api/client';
import { useTts } from '../hooks/useTts';

/** Sample line used by the 试听 buttons (AC-17). */
const PREVIEW_TEXT = '今天辛苦了，我一直都在这儿听着。';

const PERSONA_HINT: Record<Persona, string> = {
  friend: '像老朋友一样陪着聊，温和地追问',
  roast: '嘴上不饶人，但你低落时会立刻收敛',
  quiet: '只安静承接，不追问',
  custom: '用你自己的话，描述你想要的倾听者',
};

const PRESET_PERSONAS: Persona[] = ['friend', 'roast', 'quiet'];

export interface SettingsPanelProps {
  persona: Persona;
  personaDescription: string;
  /** Commit a persona choice (+ its description when custom). */
  onPersonaChange: (persona: Persona, description: string) => void;
  onClose: () => void;
}

export default function SettingsPanel({
  persona,
  personaDescription,
  onPersonaChange,
  onClose,
}: SettingsPanelProps) {
  const tts = useTts();
  const [draft, setDraft] = useState(personaDescription);
  const [descHint, setDescHint] = useState<string | undefined>(undefined);
  const [showAdvanced, setShowAdvanced] = useState(false);
  /**
   * The description editor is open. Always open while 自定义 is the active
   * persona; also opened by clicking 自定义 with no description yet — otherwise
   * there would be nowhere to write the first one.
   */
  const [customOpen, setCustomOpen] = useState(persona === 'custom');

  // Esc closes the drawer; leaving it stops any preview still playing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => () => tts.stop(), [tts.stop]);

  const voices = tts.listVoices();
  const trimmedDraft = draft.trim();

  const preview = (profileId: string) => {
    // force: the preview must sound even while the switch is off, so the user
    // can hear what they are about to enable.
    tts.speak(PREVIEW_TEXT, { force: true, voiceProfileId: profileId });
  };

  const chooseProfile = (id: string) => {
    tts.setVoiceProfile(id);
    // Picking a profile drops a stale manual override, otherwise the choice
    // would look applied but sound identical.
    tts.setManualVoiceURI('');
  };

  const choosePreset = (p: Persona) => {
    setDescHint(undefined);
    setCustomOpen(false);
    onPersonaChange(p, personaDescription);
  };

  const chooseCustom = () => {
    setCustomOpen(true);
    if (trimmedDraft === '') {
      // AC-18: an empty description can never become the active persona.
      setDescHint('先在下面写一句描述，再点保存启用');
      return;
    }
    setDescHint(undefined);
    onPersonaChange('custom', trimmedDraft);
  };

  const saveCustom = () => {
    if (trimmedDraft === '') {
      setDescHint('描述不能为空');
      return;
    }
    setDescHint('已保存，接下来的回应会用这个人格');
    onPersonaChange('custom', trimmedDraft);
  };

  const clearCustom = () => {
    setDraft('');
    setDescHint(undefined);
    setCustomOpen(false);
    onPersonaChange('friend', '');
  };

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        className="settings-panel"
        role="dialog"
        aria-modal="true"
        aria-label="设置"
      >
        <header className="settings-head">
          <h2 className="modal-title">设置</h2>
          <button
            type="button"
            className="settings-close"
            aria-label="关闭设置"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        {/* ------------------------------ 声线 (AC-17) ----------------------- */}
        <section className="settings-section">
          <div className="settings-section-head">
            <h3>设备声线</h3>
            <label className="settings-switch">
              <input
                type="checkbox"
                checked={tts.enabled}
                onChange={(e) => tts.setEnabled(e.target.checked)}
              />
              <span>{tts.enabled ? '声音已开' : '声音已关'}</span>
            </label>
          </div>

          {!tts.supported && (
            <p className="settings-note">
              这个浏览器没有可用的中文语音，设备会安静地只显示文字。
            </p>
          )}

          <div className="engine-picker" role="group" aria-label="语音引擎">
            {tts.engines.map((e) => (
              <button
                key={e.id}
                type="button"
                className="engine-chip"
                data-active={tts.ttsEngine === e.id}
                aria-pressed={tts.ttsEngine === e.id}
                onClick={() => tts.setTtsEngine(e.id)}
              >
                <span className="engine-chip-label">{e.label}</span>
                <span className="engine-chip-desc">{e.desc}</span>
              </button>
            ))}
          </div>

          <div className="voice-cards">
            {tts.profiles.map((p) => {
              const active = tts.voiceProfile === p.id;
              const sel = tts.describe(p.id);
              return (
                <div key={p.id} className="voice-card" data-active={active}>
                  <button
                    type="button"
                    className="voice-card-pick"
                    aria-pressed={active}
                    onClick={() => chooseProfile(p.id)}
                  >
                    <span className="voice-card-label">{p.label}</span>
                    <span className="voice-card-desc">{p.desc}</span>
                    <span className="voice-card-meta">
                      {sel?.voiceName ?? '无可用语音'} · 语速 {p.rate} · 音高{' '}
                      {p.pitch}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="ghost-btn voice-card-try"
                    disabled={!tts.supported}
                    onClick={() => preview(p.id)}
                  >
                    试听
                  </button>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            className="link-btn settings-advanced-toggle"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced((v) => !v)}
          >
            {showAdvanced ? '收起高级' : '高级 · 指定系统语音'}
          </button>

          {showAdvanced && (
            <div className="settings-advanced">
              <label className="settings-field">
                <span>系统中文语音</span>
                <select
                  value={tts.manualVoiceURI}
                  onChange={(e) => tts.setManualVoiceURI(e.target.value)}
                >
                  <option value="">跟随声线（推荐）</option>
                  {voices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name}（{v.lang}）
                    </option>
                  ))}
                </select>
              </label>
              <div className="settings-advanced-actions">
                <button
                  type="button"
                  className="ghost-btn"
                  disabled={!tts.supported}
                  onClick={() => tts.speak(PREVIEW_TEXT, { force: true })}
                >
                  试听当前设置
                </button>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => tts.setManualVoiceURI('')}
                >
                  重置
                </button>
              </div>
            </div>
          )}
        </section>

        {/* --------------------- 倾听人格 (AC-16 / AC-18) -------------------- */}
        <section className="settings-section">
          <div className="settings-section-head">
            <h3>倾听人格</h3>
          </div>
          <div className="persona-cards">
            {PRESET_PERSONAS.map((p) => (
              <button
                key={p}
                type="button"
                className="persona-card"
                data-active={persona === p}
                aria-pressed={persona === p}
                onClick={() => choosePreset(p)}
              >
                <span className="persona-card-label">{PERSONA_LABEL[p]}</span>
                <span className="persona-card-desc">{PERSONA_HINT[p]}</span>
              </button>
            ))}
            <button
              type="button"
              className="persona-card"
              data-active={persona === 'custom'}
              aria-pressed={persona === 'custom'}
              onClick={chooseCustom}
            >
              <span className="persona-card-label">
                {PERSONA_LABEL.custom}
              </span>
              <span className="persona-card-desc">{PERSONA_HINT.custom}</span>
            </button>
          </div>

          {(customOpen || persona === 'custom') && (
            <div className="persona-custom">
              <textarea
                className="persona-custom-input"
                rows={4}
                maxLength={PERSONA_DESC_MAX}
                value={draft}
                placeholder="你是一个成功的哲学家，知道如何对我笔记中的思考做哲学的系统分析"
                onChange={(e) => {
                  setDraft(e.target.value.slice(0, PERSONA_DESC_MAX));
                  setDescHint(undefined);
                }}
              />
              <div className="persona-custom-foot">
                <span className="persona-custom-count">
                  {draft.length} / {PERSONA_DESC_MAX}
                </span>
                <span className="persona-custom-actions">
                  <button
                    type="button"
                    className="link-btn"
                    onClick={clearCustom}
                  >
                    清除并回到老友
                  </button>
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={
                      trimmedDraft === '' ||
                      (persona === 'custom' &&
                        trimmedDraft === personaDescription)
                    }
                    onClick={saveCustom}
                  >
                    保存
                  </button>
                </span>
              </div>
            </div>
          )}

          {persona !== 'custom' && !customOpen && draft.trim() !== '' && (
            <p className="settings-note">
              已保存一段自定义描述，点上面的「自定义」即可启用。
            </p>
          )}

          {descHint && <p className="settings-hint">{descHint}</p>}
        </section>
      </aside>
    </div>
  );
}
