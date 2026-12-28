import { callable, definePlugin } from "@decky/api";
import {
  ButtonItem, Navigation, PanelSection, PanelSectionRow, SliderField, ToggleField,
} from "@decky/ui";
import { useEffect, useRef, useState } from "react";

type Mixer = {
  running: boolean;
  playback: number;
  capture: number;
  sound: boolean;
  mic: boolean;
  volume: number;
};
type Edit = ["volume", number] | ["sound" | "mic", boolean];
const getState = callable<[], Mixer>("get_state");
const change = callable<Edit, Mixer>("change");

function Mark() {
  return (
    <svg viewBox="0 0 128 128" width="22" height="22" aria-hidden="true">
      <defs>
        <linearGradient id="emotify-blue" x1=".15" y1="0" x2=".95" y2="1">
          <stop stopColor="#69ffe9"/><stop offset=".46" stopColor="#34c8fb"/>
          <stop offset="1" stopColor="#6363ff"/>
        </linearGradient>
      </defs>
      <path fill="url(#emotify-blue)" d="M56 10h16c29.2 0 53 21.3 53 49S101 108 72 108H60L37 121q-7 4-7-5v-15C13.8 92.4 3 77.3 3 59 3 31.3 26.8 10 56 10Z"/>
      <path d="M30 55v8m17-18v27m17-42v57m17-45v32m17-20v9" fill="none" stroke="#0a1525" strokeWidth="9.5" strokeLinecap="round"/>
    </svg>
  );
}

function openApp(keyboard = false) {
  const shortcut = appStore.allApps.find(a => a.appid >= 0x80000000 && a.display_name === "Emotify Deck");
  if (!shortcut?.gameid) throw new Error("Не найден ярлык Emotify Deck в Steam");
  const running = SteamUIStore.RunningApps.some(a => a.appid === shortcut.appid);
  if (keyboard && !running) throw new Error("Сначала запусти Emotify из Steam");
  if (running) {
    if (!keyboard || SteamUIStore.MainRunningAppID !== shortcut.appid) {
      SteamUIStore.SetRunningApp(shortcut.appid);
      SteamUIStore.NavigateToRunningApp(false);
    }
  } else {
    // SteamURL_RunGameIdOrJumplist. Keep the 64-bit shortcut ID as a string.
    SteamClient.Apps.RunGame(shortcut.gameid, "", 0, 404);
  }
  Navigation.CloseSideMenus();
  if (keyboard) {
    // Let the menu release focus before Steam targets the active application.
    // Do not open the keyboard over a game if the user has switched away.
    window.setTimeout(() => {
      if (SteamUIStore.MainRunningAppID === shortcut.appid &&
          SteamUIStore.RunningApps.some(a => a.appid === shortcut.appid)) {
        SteamClient.URL.ExecuteSteamURL("steam://open/keyboard");
      }
    }, 300);
  }
}

function Panel() {
  const [mixer, setMixer] = useState<Mixer>();
  const [error, setError] = useState("");
  const [launchError, setLaunchError] = useState("");
  const revision = useRef(0);
  const pending = useRef(false);
  const delay = useRef<number | undefined>(undefined);

  useEffect(() => {
    let active = true;
    let reading = false;
    async function refresh() {
      if (reading || pending.current) return;
      const current = revision.current;
      reading = true;
      try {
        const next = await getState();
        if (active && current === revision.current) {
          setMixer(next);
          setError("");
        }
      } catch {
        if (active && current === revision.current) {
          setMixer(undefined);
          setError("Нет связи с микшером");
        }
      } finally {
        reading = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => {
      active = false;
      revision.current++;
      window.clearInterval(timer);
    };
  }, []);

  // Merge rapid slider events. Still send the final value if the menu closes.
  function edit(...args: Edit) {
    const current = ++revision.current;
    pending.current = true;
    const apply = async () => {
      try {
        const updated = await change(...args);
        if (current === revision.current) {
          setMixer(updated);
          setError("");
        }
      } catch {
        if (current === revision.current) {
          setMixer(undefined);
          setError("Не удалось изменить звук");
        }
      } finally {
        if (current === revision.current) pending.current = false;
      }
    };
    if (args[0] === "volume") {
      const value = args[1];
      setMixer(old => old && { ...old, volume: value });
      window.clearTimeout(delay.current);
      delay.current = window.setTimeout(apply, 110);
    } else {
      void apply();
    }
  }

  const status = !mixer ? "Проверяю…" : !mixer.running ? "Не запущено"
    : mixer.capture ? (mixer.mic ? "Микрофон включён" : "Микрофон выключен") : "Запущено";
  const onLaunch = (keyboard = false) => {
    try {
      setLaunchError("");
      openApp(keyboard);
    } catch (e) {
      setLaunchError(e instanceof Error && /^(Не найден|Сначала запусти)/.test(e.message)
        ? e.message : "Не удалось открыть Emotify");
    }
  };
  return (
    <div data-emotify-panel="">
      <PanelSection>
        <PanelSectionRow>
          <div role="status" style={{ display: "flex", alignItems: "center", gap: 9, paddingBottom: 10, fontSize: 14 }}>
            <span style={{ width: 9, height: 9, borderRadius: "50%", flexShrink: 0,
              background: error || launchError || (mixer?.capture && !mixer.mic) ? "#ffb56a"
                : mixer?.running ? "#5decd9" : "#8498aa" }}/>
            {launchError || error || status}
          </div>
        </PanelSectionRow>
        <PanelSectionRow data-emotify-launch="">
          <ButtonItem layout="below" onClick={() => onLaunch()}>
            {mixer?.running ? "Перейти в Emotify" : "Запустить Emotify"}
          </ButtonItem>
        </PanelSectionRow>
        <PanelSectionRow data-emotify-keyboard="">
          <ButtonItem layout="below" disabled={!mixer?.running} onClick={() => onLaunch(true)}>
            <span style={{ display: "flex", gap: 9, alignItems: "center", justifyContent: "center" }}>
              <svg width="20" height="15" viewBox="0 0 24 18" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                <rect x="1" y="1" width="22" height="16" rx="3"/>
                <path d="M5 5h.2M9.6 5h.2M14.2 5h.2M18.8 5h.2M5 9h.2M9.6 9h.2M14.2 9h.2M18.8 9h.2M8 13h8"/>
              </svg>
              Клавиатура
            </span>
          </ButtonItem>
        </PanelSectionRow>
      </PanelSection>
      <PanelSection title="Голос и звук">
        <PanelSectionRow data-emotify-mic="">
          <ToggleField label="Микрофон" checked={!!mixer?.mic} disabled={!mixer?.capture}
            description={mixer?.capture ? "Только для текущего подключения" : "Доступен в голосовой комнате"}
            onChange={v => edit("mic", v)}/>
        </PanelSectionRow>
        <PanelSectionRow data-emotify-sound="">
          <ToggleField label="Звук Emotify" checked={!!mixer?.sound} disabled={!mixer?.playback}
            onChange={v => edit("sound", v)}/>
        </PanelSectionRow>
        <PanelSectionRow data-emotify-volume="">
          <SliderField label="Громкость" showValue valueSuffix="%" value={mixer?.volume ?? 100}
            min={0} max={100} step={5} minimumDpadGranularity={5} disabled={!mixer?.playback}
            description={mixer?.playback ? undefined : "Доступна, когда в Emotify есть звук"}
            onChange={v => edit("volume", Math.round(v))}/>
        </PanelSectionRow>
      </PanelSection>
    </div>
  );
}

export default definePlugin(() => ({
  name: "Emotify",
  icon: <Mark/>,
  content: <Panel/>,
}));
