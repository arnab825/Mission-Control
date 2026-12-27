"""
Voice assistance manager — Mission Control.

TTS (Text-to-Speech):
  Primary  : Windows SAPI5 via win32com (Direct COM)
  Cloud    : Google Cloud TTS (Free gTTS style) & ElevenLabs (Premium)

STT (Speech-to-Text):
  Primary  : Google Web Speech API (Free)
  Fallback : Sphinx Offline

Profile personalities:
  Aero (Cloud)        Google TTS              — high-quality cloud voice
  Valkyrie (Agile)    Zira, Rate=+2, Vol=100  — quick & energetic (local)
  Intel (Synthetic)   Zira, Rate=+1, Vol= 80  — crisp, quieter (local)
  Tactical (Male)     David,Rate=-1, Vol=100  — calm, authoritative (local)
  Overwatch (Heavy)   David,Rate=-2, Vol=100  — slow, commanding (local)
"""
import threading
import logging
import queue
import time
import requests
import os
import json
import tempfile
import wave
import shutil
import subprocess
import pygame
import re
from pathlib import Path
from typing import Optional, Dict

import warnings
with warnings.catch_warnings():
    warnings.filterwarnings("ignore", category=DeprecationWarning)
    import speech_recognition as sr

try:
    import sounddevice as sd
except ImportError:
    sd = None


class SoundDeviceMicrophone(sr.AudioSource):
    """Clean microphone audio source powered by sounddevice for Python 3.14+."""
    def __init__(self, device_index=None, sample_rate=16000, chunk_size=1024):
        self.device_index = device_index
        self.SAMPLE_RATE = sample_rate
        self.CHUNK = chunk_size
        self.SAMPLE_WIDTH = 2
        self.stream = None

    def __enter__(self):
        if sd is None:
            raise RuntimeError("sounddevice is not installed.")
        self.raw_stream = sd.RawInputStream(
            samplerate=self.SAMPLE_RATE,
            blocksize=self.CHUNK,
            device=self.device_index,
            channels=1,
            dtype='int16'
        )
        self.raw_stream.start()

        class _StreamWrapper:
            def __init__(self, raw_stream):
                self.raw_stream = raw_stream

            def read(self, size):
                buf, _ = self.raw_stream.read(size)
                return bytes(buf)

            def close(self):
                try:
                    if not self.raw_stream.stopped:
                        self.raw_stream.stop()
                finally:
                    self.raw_stream.close()

        self.stream = _StreamWrapper(self.raw_stream)
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        if self.stream:
            self.stream.close()
            self.stream = None


def get_microphone_source(device_index=None):
    """Instantiate a working microphone source using PyAudio or sounddevice."""
    try:
        return sr.Microphone(device_index=device_index)
    except Exception:
        if sd is not None:
            return SoundDeviceMicrophone(device_index=device_index)
        raise


logger = logging.getLogger(__name__)

# ── SAPI5 via win32com ─────────────────────────────────────────────────────────


# ── Profile table ─────────────────────────────────────────────────────────────
# (gender, sapi5_rate, sapi5_volume, sapi5_pitch, preferred_provider)
PROFILES = {
    # --- Google ---
    "aero (cloud)":       ("female", 0,  100,  0, "google"),
    "nova (neural)":      ("female", 0,  100, -2, "google"),
    "echo (standard)":    ("female", 1,  100,  2, "google"),
    
    # --- ElevenLabs ---
    "rachel (pro)":       ("female", 0,  100,  0, "elevenlabs"),
    "adam (deep)":        ("male",  -1,  100, -2, "elevenlabs"),
    "antoni (tactical)":  ("male",   0,  100,  0, "elevenlabs"),
    
    # --- Local (SAPI5) ---
    "tactical (male)":    ("male",  -1,  100,  0, "piper"),
    "valkyrie (agile)":   ("female", 2,  100,  5, "piper"),
    "intel (synthetic)":  ("female", 1,   80, -3, "piper"),
    "overwatch (heavy)":  ("male",  -2,  100, -5, "piper"),
}
DEFAULT_PROFILE = "aero (cloud)"

PIPER_VOICE_MAP = {
    "tactical (male)":   "en_US-ryan-medium.onnx",
    "valkyrie (agile)":  "en_US-amy-medium.onnx",
    "intel (synthetic)": "en_US-lessac-medium.onnx",
    "overwatch (heavy)": "en_US-danny-low.onnx",
}

DEFAULT_TTS_LEXICON = {
    r"\bFPS\b": "frames per second",
    r"\bdGPU\b": "discrete GPU",
    r"\biGPU\b": "integrated GPU",
    r"\bVRAM\b": "video RAM",
    r"\bNVENC\b": "N-VENC",
    r"\bDLSS\b": "D-L-S-S",
    r"\bDXVK\b": "D-X-V-K",
    r"\bRPCS3\b": "R-P-C-S-3",
    r"\bPCSX2\b": "P-C-S-X-2",
    r"\bMUX\b": "mux",
    r"(\d+(?:\.\d+)?)°C": r"\1 degrees Celsius",
}








class VoiceManager:
    def __init__(self, config=None):
        self.speech_queue: queue.Queue = queue.Queue()
        self.is_listening = False
        self._tts_thread: Optional[threading.Thread] = None
        self._stt_thread: Optional[threading.Thread] = None
        self._running = False
        self._stt_ready = False
        self.on_command_received = None

        self.enabled = True
        # chat_tts_muted: lightweight mute for typed-chat TTS, toggled by frontend
        # Does NOT disable mic/STT or the co-pilot voice loop
        self.chat_tts_muted = False
        self.voice_profile = DEFAULT_PROFILE
        self.speech_provider = "google"
        self.stt_provider = "auto"
        self.nvidia_api_key = ""
        self.elevenlabs_api_key = ""
        self.elevenlabs_voice_id = "21m00Tcm4TlvDq8ikWAM"
        self._piper_voices: Dict[str, object] = {}
        self._tts_lexicon = self._load_tts_lexicon()
        
        self.bridge = None # For frontend telemetry

        self._pending_update: Optional[tuple] = None
        self._pending_lock = threading.Lock()

        # Voice Macro Engine (Feature 3)
        try:
            from voice.voice_macros import VoiceMacroEngine
            self.macro_engine = VoiceMacroEngine(config=config)
            logger.info(f"[Voice] Macro engine initialized with {len(self.macro_engine.list_macros())} macros")
        except Exception as e:
            self.macro_engine = None
            logger.debug(f"[Voice] Macro engine not available: {e}")

        try:
            pygame.mixer.pre_init(44100, -16, 2, 4096)
            pygame.mixer.init()
        except Exception as e:
            logger.warning(f"Failed to initialize pygame mixer: {e}")

        self.recognizer = sr.Recognizer()
        self.recognizer.pause_threshold = 2.0  # Allow natural conversational pauses without aggressive early cut-offs
        self.recognizer.non_speaking_duration = 1.5 # Wait longer before assuming end of phrase
        self.recognizer.dynamic_energy_threshold = True # Adapt to changing mic volume automatically
        self.recognizer.energy_threshold = 400
        self._is_speaking = False
        self.apply_config(config or {})

    def _profile_params(self, profile: str) -> tuple:
        key = profile.lower().strip()
        # Find match by substring for robustness (e.g. "Tactical" matches "Tactical (Male)")
        match_key = DEFAULT_PROFILE
        for p_key in PROFILES:
            if key in p_key:
                match_key = p_key
                break
        
        gender, rate, vol, pitch, provider = PROFILES.get(match_key, PROFILES[DEFAULT_PROFILE])
        return gender, rate, vol, pitch, provider

    def apply_config(self, config: dict):
        self.config = config
        vc = config.get("voice", {})
        agent_cfg = config.get("ai_agent", {})
        
        prev_enabled = getattr(self, "enabled", True)
        self.enabled = vc.get("enabled", True)
        
        if prev_enabled and not self.enabled:
            logger.info("Voice synthesis disabled. Interrupting active audio and stopping listeners.")
            self.stop_speaking()
            self.stop_listening()
        elif not prev_enabled and self.enabled:
            logger.info("Voice synthesis enabled. Re-starting voice services.")
            self.start()
            
        self.speech_provider = agent_cfg.get("speech_provider", "google")
        self.stt_provider = agent_cfg.get("stt_provider", "auto")
        self.elevenlabs_api_key = os.environ.get("ELEVENLABS_API_KEY", "")
        self.elevenlabs_voice_id = os.environ.get("ELEVENLABS_VOICE_ID", "21m00Tcm4TlvDq8ikWAM")
        
        new_profile = vc.get("profile", "Aero (Cloud)")
        self.voice_profile = new_profile
        token, p_rate, vol, p_pitch, provider = self._profile_params(new_profile)
        
        # Only override the profile's rate if the user set a custom rate in the spinner
        custom_rate = vc.get("tts_rate", 175)
        if custom_rate != 175:
            delta = round((custom_rate - 175) / 17)
            final_rate = p_rate + delta
        else:
            final_rate = p_rate
            
        final_rate = max(-10, min(10, final_rate))
            
        with self._pending_lock:
            self._pending_update = (token, final_rate, vol, p_pitch)
        
        logger.info(f"Applied Profile: {new_profile} | Rate: {final_rate} | Pitch: {p_pitch}")

    def _apply_pending_update(self):
        with self._pending_lock:
            update = self._pending_update
            self._pending_update = None

    def start(self):
        if not self.enabled: return
        if not self._running:
            self._running = True
            self._tts_thread = threading.Thread(target=self._tts_loop, daemon=True, name="VoiceTTS")
            self._tts_thread.start()
        self.start_listening()

    def start_listening(self):
        if not self.enabled or self.is_listening: return
        self.is_listening = True
        if self._stt_thread and self._stt_thread.is_alive():
            logger.info("VoiceSTT thread already alive and running, skipping spawn.")
            return
        self._stt_thread = threading.Thread(target=self._stt_loop, daemon=True, name="VoiceSTT")
        self._stt_thread.start()

    def stop_listening(self):
        self.is_listening = False
        # If we have an active stream, close it to immediately unblock recognizer.listen()
        if hasattr(self, '_active_mic_stream') and self._active_mic_stream:
            try:
                self._active_mic_stream.close()
                self._active_mic_stream = None
            except:
                pass
        if self.bridge:
            self.bridge.update_state({"agent_response": "Voice note aborted."})

    def stop(self):
        self._running = False
        self.is_listening = False
        self.stop_speaking()

    def stop_speaking(self):
        """Immediately interrupt active text-to-speech."""
        try:
            # Clear pending queue
            with self.speech_queue.mutex:
                self.speech_queue.queue.clear()
            # Stop pygame if playing
            try:
                import pygame
                if pygame.mixer.get_init() and pygame.mixer.music.get_busy():
                    pygame.mixer.music.stop()
            except Exception:
                pass
            # Stop the speaker wrapper (SAPI5 or pyttsx3)
            
            logger.info("Voice TTS interrupted.")
        except Exception as e:
            logger.error(f"Failed to stop speaking: {e}")

    def mute_chat_tts(self):
        """Mute TTS for typed chat responses (does not affect mic/co-pilot)."""
        self.chat_tts_muted = True
        # Clear the speech queue and stop pygame audio.
        try:
            with self.speech_queue.mutex:
                self.speech_queue.queue.clear()
        except Exception:
            pass
        try:
            if pygame.mixer.get_init() and pygame.mixer.music.get_busy():
                pygame.mixer.music.stop()
        except Exception:
            pass
        logger.info("Chat TTS muted.")

    def unmute_chat_tts(self):
        """Unmute TTS for typed chat responses and ensure the TTS thread is alive."""
        self.chat_tts_muted = False
        # Re-apply voice profile config so the correct voice plays immediately
        with self._pending_lock:
            if hasattr(self, 'config') and self.config:
                vc = self.config.get('voice', {})
                new_profile = vc.get('profile', 'Aero (Cloud)')
                self.voice_profile = new_profile
                token, p_rate, vol, p_pitch, _ = self._profile_params(new_profile)
                self._pending_update = (token, p_rate, vol, p_pitch)
        # Restart TTS thread if it has died
        if self._tts_thread is None or not self._tts_thread.is_alive():
            logger.info("TTS worker thread auto-initialized.")
            self._running = True
            self._tts_thread = threading.Thread(target=self._tts_loop, daemon=True, name="VoiceTTS")
            self._tts_thread.start()
        logger.info("Chat TTS unmuted.")

    def speak(self, text: str, force: bool = False):
        if not self.enabled: return
        if self.chat_tts_muted and not force: return
        # Auto-heal: restart TTS thread if it died unexpectedly
        if self._running and (self._tts_thread is None or not self._tts_thread.is_alive()):
            logger.info("TTS worker thread auto-restored in speak().")
            self._tts_thread = threading.Thread(target=self._tts_loop, daemon=True, name="VoiceTTS")
            self._tts_thread.start()
        
        if not text or not str(text).strip():
            return

        # 1. Strip bracket command tags (e.g. [SYSTEM_COMMAND:...], [LAUNCH_COMMAND:...], [WebSearchTrigger:...])
        clean_text = re.sub(r'\[\s*(?:SYSTEM_COMMAND|LAUNCH_COMMAND|WebSearchTrigger|[A-Z_]{3,}):[^\]]*\]', '', text, flags=re.IGNORECASE)
        # Also strip any generic square bracket commands [cmd: ...]
        clean_text = re.sub(r'\[\s*[a-zA-Z0-9_-]+:[^\]]*\]', '', clean_text)
        
        # 2. Convert markdown links [Label](url) -> Label so TTS reads the label rather than a URL
        clean_text = re.sub(r'\[([^\]]+)\]\([^\)]+\)', r'\1', clean_text)
        
        # 3. Strip standalone URLs (http://, https://, www.)
        clean_text = re.sub(r'https?://\S+|www\.\S+', '', clean_text)

        # 4. Remove markdown formatting characters (*, `, ~, #, >, |, etc.) that TTS might pronounce
        clean_text = re.sub(r'[*`~]', '', clean_text)
        clean_text = re.sub(r'[_#|>]', ' ', clean_text)
        
        # 5. Remove emojis
        try:
            import emoji
            clean_text = emoji.replace_emoji(clean_text, replace='')
        except ImportError:
            pass
        
        # 6. Normalize whitespace and fix punctuation spacing (e.g. avoid 'Pulse :' -> 'Pulse:')
        clean_text = re.sub(r'\s+', ' ', clean_text)
        clean_text = re.sub(r'\s+([:,\.\?!])', r'\1', clean_text).strip()
        if not clean_text:
            return

        clean_text = self._normalize_tts_pronunciation(clean_text)
        self.speech_queue.put(clean_text)

    def _load_tts_lexicon(self) -> Dict[str, str]:
        lexicon = dict(DEFAULT_TTS_LEXICON)
        lexicon_path = Path(__file__).resolve().parent.parent / "data" / "tts_lexicon.json"
        if lexicon_path.exists():
            try:
                custom = json.loads(lexicon_path.read_text(encoding="utf-8"))
                if isinstance(custom, dict):
                    for k, v in custom.items():
                        if isinstance(k, str) and isinstance(v, str):
                            lexicon[k] = v
            except Exception as e:
                logger.debug(f"Failed to load custom TTS lexicon: {e}")
        return lexicon

    def _normalize_tts_pronunciation(self, text: str) -> str:
        out = text
        for pattern, replacement in self._tts_lexicon.items():
            try:
                out = re.sub(pattern, replacement, out)
            except re.error:
                continue
        return out

    def _tts_loop(self):
        try:
            import pygame
            pygame.mixer.init()
        except Exception:
            pass

        self._apply_pending_update()

        while self._running:
            try:
                try:
                    text = self.speech_queue.get(timeout=0.5)
                except queue.Empty:
                    self._apply_pending_update()
                    continue

                self._apply_pending_update()
                
                # Discard items queued before the user muted TTS
                if self.chat_tts_muted:
                    continue
                
                self._is_speaking = True
                try:
                    # Get engine info for this profile
                    _, _, _, _, pref_provider = self._profile_params(self.voice_profile)
                    
                    logger.info(f"Speaking: {text[:60]}... | Mode: {pref_provider}")
                    spoken = False
                    
                    # Determine provider based on global settings first
                    active_provider = self.speech_provider
                    
                    if active_provider == "elevenlabs" and self.elevenlabs_api_key:
                        spoken = self._speak_elevenlabs(text)
                    elif active_provider == "edge":
                        spoken = self._speak_edge(text)
                    elif active_provider == "piper":
                        spoken = self._speak_piper(text)
                    elif active_provider == "google":
                        spoken = self._speak_google(text)
                    
                    # Fallback if global failed or was invalid
                    if not spoken:
                        logger.warning(f"No TTS output for text: {text}")
                        if self.elevenlabs_api_key and pref_provider == "elevenlabs":
                            spoken = self._speak_elevenlabs(text)
                        if not spoken and pref_provider == "piper":
                            spoken = self._speak_piper(text)
                        if not spoken:
                            spoken = self._speak_google(text)
                        
                        
                finally:
                    self._is_speaking = False
            except Exception as e:
                logger.debug(f"TTS Loop iteration error: {e}")
                time.sleep(0.1)

    def _split_text(self, text: str, max_chars: int = 180) -> list:
        # Split text into chunks of under max_chars characters safely at word boundaries
        words = text.split()
        chunks = []
        current_chunk = []
        current_len = 0
        for word in words:
            if current_len + len(word) + 1 > max_chars:
                if current_chunk:
                    chunks.append(" ".join(current_chunk))
                current_chunk = [word]
                current_len = len(word)
            else:
                current_chunk.append(word)
                current_len += len(word) + 1
        if current_chunk:
            chunks.append(" ".join(current_chunk))
        return chunks

    def _speak_google(self, text: str) -> bool:
        try:
            chunks = self._split_text(text, 180)
            for i, chunk in enumerate(chunks):
                if not self._running or not self.enabled or self.chat_tts_muted: 
                    break
                url = "https://translate.google.com/translate_tts"
                params = {"ie": "UTF-8", "q": chunk, "tl": "en", "client": "tw-ob"}
                r = requests.get(url, params=params, timeout=5)
                if r.status_code != 200: 
                    # If Google fails, speak remaining chunks with fallback to avoid repeating
                    remaining = " ".join(chunks[i:])
                    
                    return True # Return true so caller doesn't re-speak the whole text
                with tempfile.NamedTemporaryFile(delete=False, suffix=".mp3") as tmp:
                    tmp.write(r.content)
                    tmp_path = tmp.name
                try:
                    pygame.mixer.music.load(tmp_path)
                    pygame.mixer.music.play()
                    while pygame.mixer.music.get_busy() and self._running and self.enabled and not self.chat_tts_muted:
                        time.sleep(0.05)
                finally:
                    try:
                        pygame.mixer.music.unload()
                        os.remove(tmp_path)
                    except: pass
            return True
        except Exception as e:
            logger.error(f"Google TTS speak failed: {e}")
            return False

    def _speak_edge(self, text: str) -> bool:
        try:
            import edge_tts
            import asyncio
            
            token, rate, vol, pitch, provider = self._profile_params(self.voice_profile)
            # Use male voice if profile is male, else female
            voice = "en-US-ChristopherNeural" if token == "male" else "en-US-AriaNeural"
            
            rate_str = "+0%"
            if rate != 0:
                rate_pct = rate * 10
                rate_str = f"+{rate_pct}%" if rate > 0 else f"{rate_pct}%"
                
            pitch_str = "+0Hz"
            if pitch != 0:
                pitch_str = f"+{pitch}Hz" if pitch > 0 else f"{pitch}Hz"
                
            chunks = self._split_text(text, 180)
            
            for chunk in chunks:
                if not self._running or not self.enabled or self.chat_tts_muted:
                    break
                    
                async def generate_edge(text_chunk):
                    communicate = edge_tts.Communicate(text_chunk, voice, rate=rate_str, pitch=pitch_str)
                    with tempfile.NamedTemporaryFile(delete=False, suffix=".mp3") as tmp:
                        await communicate.save(tmp.name)
                        return tmp.name
                        
                tmp_path = asyncio.run(generate_edge(chunk))
                try:
                    import pygame
                    pygame.mixer.music.load(tmp_path)
                    pygame.mixer.music.play()
                    while pygame.mixer.music.get_busy() and self._running and self.enabled and not self.chat_tts_muted:
                        time.sleep(0.05)
                finally:
                    try:
                        pygame.mixer.music.unload()
                        os.remove(tmp_path)
                    except: pass
                    
            return True
        except Exception as e:
            logger.error(f"Edge TTS speak failed: {e}")
            return False

    def _resolve_piper_model(self) -> Optional[Path]:
        """Find a local Piper .onnx voice model matching the active profile or any available .onnx."""
        vc = self.config.get("voice", {}) if hasattr(self, "config") and self.config else {}
        explicit = vc.get("piper_model_path")
        if explicit and Path(explicit).exists():
            return Path(explicit)

        candidate_dirs = [Path(__file__).resolve().parent.parent / "models" / "piper"]
        local_appdata = os.environ.get("LOCALAPPDATA")
        if local_appdata:
            candidate_dirs.insert(0, Path(local_appdata) / "MissionControl" / "models" / "piper")

        profile_key = (self.voice_profile or DEFAULT_PROFILE).lower().strip()
        target_name = None
        for k, fname in PIPER_VOICE_MAP.items():
            if profile_key in k or k in profile_key:
                target_name = fname
                break

        for d in candidate_dirs:
            if not d.is_dir():
                continue
            if target_name and (d / target_name).exists():
                return d / target_name
            onnx_files = sorted(d.glob("*.onnx"))
            if onnx_files:
                return onnx_files[0]
        return None

    def _speak_piper(self, text: str) -> bool:
        """Synthesize speech locally using Piper neural ONNX voices."""
        model_path = self._resolve_piper_model()
        if not model_path:
            logger.warning("Piper TTS model (.onnx) not found in models/piper; skipping Piper.")
            return False

        _, rate, vol, _, _ = self._profile_params(self.voice_profile)
        length_scale = max(0.6, min(1.6, 1.0 - (rate * 0.08)))
        volume_scale = max(0.1, min(1.0, vol / 100.0))

        with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as tmp:
            tmp_path = tmp.name

        try:
            synthesized = False
            try:
                from piper import PiperVoice, SynthesisConfig

                key = str(model_path)
                voice = self._piper_voices.get(key)
                if voice is None:
                    voice = PiperVoice.load(key)
                    self._piper_voices[key] = voice

                syn_cfg = SynthesisConfig(length_scale=length_scale, volume=volume_scale)
                with wave.open(tmp_path, "wb") as wav_file:
                    voice.synthesize_wav(text, wav_file, syn_config=syn_cfg)
                synthesized = True
            except Exception as py_err:
                logger.debug(f"Piper Python API failed ({py_err}), trying piper CLI...")
                piper_exe = shutil.which("piper") or str(Path(os.sys.executable).parent / "piper.exe")
                if Path(piper_exe).exists() or shutil.which("piper"):
                    proc = subprocess.run(
                        [piper_exe, "--model", str(model_path), "--output_file", tmp_path, "--length_scale", str(length_scale)],
                        input=text.encode("utf-8"),
                        capture_output=True,
                        timeout=15,
                    )
                    synthesized = proc.returncode == 0 and Path(tmp_path).exists()

            if not synthesized:
                return False

            pygame.mixer.music.load(tmp_path)
            pygame.mixer.music.play()
            while pygame.mixer.music.get_busy() and self._running and self.enabled and not self.chat_tts_muted:
                time.sleep(0.05)
            return True
        except Exception as e:
            logger.error(f"Piper TTS speak failed: {e}")
            return False
        finally:
            try:
                pygame.mixer.music.unload()
            except Exception:
                pass
            try:
                if os.path.exists(tmp_path):
                    os.remove(tmp_path)
            except Exception:
                pass



    def _speak_elevenlabs(self, text: str) -> bool:
        try:
            url = f"https://api.elevenlabs.io/v1/text-to-speech/{self.elevenlabs_voice_id}"
            headers = {"xi-api-key": self.elevenlabs_api_key, "Content-Type": "application/json", "Accept": "audio/mpeg"}
            payload = {"text": text, "model_id": "eleven_multilingual_v2", "voice_settings": {"stability": 0.5, "similarity_boost": 0.75}}
            r = requests.post(url, headers=headers, json=payload, timeout=10)
            if r.status_code != 200: return False
            with tempfile.NamedTemporaryFile(delete=False, suffix=".mp3") as tmp:
                tmp.write(r.content)
                tmp_path = tmp.name
            try:
                pygame.mixer.music.load(tmp_path)
                pygame.mixer.music.play()
                while pygame.mixer.music.get_busy(): time.sleep(0.1)
                return True
            finally:
                try:
                    pygame.mixer.music.unload()
                    os.remove(tmp_path)
                except: pass
        except: return False

    def _stt_loop(self):
        try:
            with get_microphone_source() as source:
                self.recognizer.adjust_for_ambient_noise(source, duration=0.5)
                self.recognizer.dynamic_energy_threshold = False
                self._stt_ready = True
                while self._running and self.is_listening:
                    try:
                        if getattr(self, '_is_speaking', False):
                            time.sleep(0.1)
                            continue

                        # Store stream reference for forcible abort
                        self._active_mic_stream = getattr(source, 'stream', None)
                        
                        audio = self.recognizer.listen(source, timeout=1.0, phrase_time_limit=15.0)
                        
                        self._active_mic_stream = None
                        
                        if not self.is_listening or getattr(self, '_is_speaking', False):
                            # Ignore audio captured while TTS is speaking (prevents feedback loops)
                            continue

                        if self.bridge:
                            self.bridge.update_state({"agent_response": "🎙️ Processing audio..."})

                        # Dispatch transcription to a background thread to avoid blocking the mic
                        def _transcribe_and_dispatch(audio_data):
                            text = self._transcribe(audio_data)
                            if text and len(text.strip()) > 1:
                                # Final check to ensure we aren't responding to our own TTS
                                if getattr(self, '_is_speaking', False): return
                                logger.info(f"[VOICE] STT: \"{text}\"")
                                if self.on_command_received: self.on_command_received(text)
                                if self.bridge:
                                    self.bridge.update_state({"agent_response": f"🎙️ You: {text}"})
                                
                        t = threading.Thread(target=_transcribe_and_dispatch, args=(audio,), daemon=True)
                        t.start()
                        
                    except sr.WaitTimeoutError: continue
                    except sr.UnknownValueError: continue
                    except sr.RequestError as e:
                        logger.error(f"STT API error: {e}")
                        time.sleep(2.0)
        except: self._stt_ready = False

    def _resolve_whisper_model(self) -> Optional[Path]:
        """Locate local ggml-tiny.bin (or any ggml*.bin) Whisper model if installed."""
        candidate_dirs = [Path(__file__).resolve().parent.parent / "models"]
        local_appdata = os.environ.get("LOCALAPPDATA")
        if local_appdata:
            candidate_dirs.insert(0, Path(local_appdata) / "MissionControl" / "models")
        for d in candidate_dirs:
            if not d.is_dir():
                continue
            tiny = d / "ggml-tiny.bin"
            if tiny.exists():
                return tiny
            bins = sorted(d.glob("ggml*.bin"))
            if bins:
                return bins[0]
        return None

    def _transcribe_whisper(self, audio_data) -> Optional[str]:
        """Attempt local offline Whisper transcription via faster-whisper, openai-whisper, or whisper-cli."""
        wav_bytes = audio_data.get_wav_data(convert_rate=16000, convert_width=2)
        with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as tmp:
            tmp.write(wav_bytes)
            tmp_path = tmp.name

        try:
            try:
                from faster_whisper import WhisperModel  # type: ignore

                if not hasattr(self, "_faster_whisper_model"):
                    self._faster_whisper_model = WhisperModel("tiny.en", device="cpu", compute_type="int8")
                segments, _ = self._faster_whisper_model.transcribe(tmp_path, beam_size=1)
                text = " ".join(seg.text.strip() for seg in segments).strip()
                if text:
                    return text
            except ImportError:
                pass

            try:
                import whisper  # type: ignore

                if not hasattr(self, "_openai_whisper_model"):
                    self._openai_whisper_model = whisper.load_model("tiny.en")
                res = self._openai_whisper_model.transcribe(tmp_path, fp16=False)
                text = str(res.get("text", "")).strip()
                if text:
                    return text
            except ImportError:
                pass

            model_bin = self._resolve_whisper_model()
            whisper_cli = shutil.which("whisper-cli") or shutil.which("main")
            if model_bin and whisper_cli:
                proc = subprocess.run(
                    [whisper_cli, "-m", str(model_bin), "-f", tmp_path, "-nt"],
                    capture_output=True,
                    text=True,
                    timeout=15,
                )
                if proc.returncode == 0 and proc.stdout.strip():
                    return proc.stdout.strip()
        except Exception as e:
            logger.debug(f"Local Whisper STT failed: {e}")
        finally:
            try:
                if os.path.exists(tmp_path):
                    os.remove(tmp_path)
            except Exception:
                pass
        return None

    def _transcribe(self, audio_data) -> Optional[str]:
        provider = (getattr(self, "stt_provider", "auto") or "auto").lower()
        if provider in ("whisper", "auto"):
            local_text = self._transcribe_whisper(audio_data)
            if local_text:
                return local_text
            if provider == "whisper":
                return None

        try:
            return self.recognizer.recognize_google(audio_data, language="en-US")
        except Exception as e:
            # Sphinx fallback is disabled because it severely hallucinates random text from background noise
            logger.debug(f"Google STT failed: {e}")
            return None

    def test_voice(self, profile: Optional[str] = None) -> bool:
        if profile:
            token, rate, vol, pitch, provider = self._profile_params(profile)
            with self._pending_lock: self._pending_update = (token, rate, vol, pitch)
            self.voice_profile = profile
        self.speak(f"Mission Control voice test. Profile active: {self.voice_profile}.", force=True)
        return True
