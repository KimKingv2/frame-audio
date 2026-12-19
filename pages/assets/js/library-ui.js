import { getOpenListFileInfo } from "./openlist-client.js?v=20261215-android-native-openlist-api-r1";
import { parseSynchronizedLyrics, createAudioVolumeTransitionController } from "./player-effects.js?v=20261214-track-switch-pop-r1";
import { readCatalogCache, openCatalogCache, clearCatalogStore, putCatalogBatch, writeCatalogMeta, readCachedArtwork, writeCachedArtwork, pruneArtworkCache } from "./catalog-cache.js?v=20261214-track-catalog-paint-r1";
import { normalizeSearchText } from "./search-normalization.js?v=20261214-bilingual-search-r1";

const PERIODS = [["week","近 7 日"],["month","近 30 日"],["year","近 365 日"],["all","全部時間"]];
const RECENT_TRACKS_CACHE_TTL_MS=30_000;
const PLAYBACK_QUEUE_STORAGE_KEY = "frame-audio-playback-queue-v1";
const PLAYBACK_POSITION_STORAGE_KEY = "frame-audio-playback-position-v1";
const USER_PLAYLISTS_STORAGE_KEY = "frame-audio-user-playlists-v1";
const FAVORITES_PLAYLIST_ID = "favorites";

export function initLibraryUI(options = {}) {
  const root = document.querySelector("#library-content");
  const audio = document.querySelector("#audio-player");
  const audioTransitions = createAudioVolumeTransitionController(audio);
  const $ = selector => document.querySelector(selector);
  const defaultDocumentTitle = document.title || "FRAME Audio";
  let lastMediaPositionUpdate = 0;
  let lastAndroidMediaPositionUpdate = 0;
  let mediaMetadataItemKey = "";
  let mediaSessionArtworkRequestId = 0;
  let mediaSessionArtworkPendingKey = "";
  let activeAudioTimingCleanup = null;
  let playbackNoticeTimer = 0;
  let activePlaybackProviderLabel = "VPS Alist";
  const playbackLogEntries = [];
  let mediaSessionArtworkObjectUrl = "";
  let mediaSessionArtworkObjectUrlKey = "";
  const state = {
    view:"music",lastLibraryView:"music",tracks:[],folders:[],shows:[],episodes:[],recentTracks:[],recentTrackRows:[],recentTrackRowsLoadedAt:0,playlists:[],selectedFolder:null,selectedPlaylistId:"",playlistDialogItem:null,loaded:false,loadedAt:0,busy:false,trackPage:0,
    selectedShowId:"",selectedAlbum:null,search:"",searchComposing:false,items:[],itemType:"track",reportPeriod:"week",reportType:"episode",
    errors:[],currentItem:null,queue:[],queueIndex:-1,queueLabel:"播放列表",queueSyncToken:0,queueSyncPending:false,session:null,tickAt:0,speed:1,
    lastProgressSave:0,restorePositionMs:0,playRequestId:0,
    preloadEntry:null,preloadAudio:null,preloadGeneration:0,restoredPlaybackPending:false,lastLocalPositionSaveAt:0,
    playMode:"sequential",shuffleEnabled:false,shuffleOrder:[],shufflePosition:-1,
    lyricsCues:[],lyricsPlainLines:[],lyricsActiveIndex:-1,
    lyricsScrollPause:new WeakMap(),homeReady:false,catalogCounts:{tracks:0,folders:0,shows:0,episodes:0},catalogRevision:"",catalogRevisions:{tracks:"",folders:"",shows:"",episodes:""},
    catalogKindsLoaded:{tracks:false,folders:false,shows:false,episodes:false},
    catalogProgress:{tracks:{phase:"idle"},folders:{phase:"idle"},shows:{phase:"idle"},episodes:{phase:"idle"}}
  };
  const PLAY_MODES=["sequential","repeat-one","repeat-all"];
  function normalizePlayerSpeed(value){
    if(value===null||value===undefined||String(value).trim()==="")return 1;
    const rate=Number(value);
    if(!Number.isFinite(rate))return 1;
    return Math.min(14,Math.max(6,Math.round(rate*10)))/10;
  }
  function playerSpeedOptionValue(value){return normalizePlayerSpeed(value).toFixed(1);}
  const PLAYER_CONTROL_ICONS=Object.freeze({
    shuffle:'<svg class="player-utility-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M16 4h4v4M4 7h2.3c3.9 0 5.5 10 9.4 10H20m-4-4 4 4-4 4M4 17h2.3c1.8 0 3.1-1.5 4.3-3.3M14 7.1c.6-.1 1.2-.1 1.7-.1H20m-4-4 4 4-4 4"/></svg>',
    sequential:'<svg class="player-utility-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 6h2m4 0h8M5 12h2m4 0h8M5 18h2m4 0h8"/><circle cx="4" cy="6" r=".7" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r=".7" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r=".7" fill="currentColor" stroke="none"/></svg>',
    repeatOne:'<svg class="player-utility-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M16 4h4v4M4 9V8a4 4 0 0 1 4-4h12m-4 12 4 4-4 4M20 15v1a4 4 0 0 1-4 4H4"/><circle cx="12" cy="12" r="4.1"/><path d="M12.8 10.2v3.7m-1.5-2.5 1.5-1.2"/></svg>',
    repeatAll:'<svg class="player-utility-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M16 4h4v4M4 9V8a4 4 0 0 1 4-4h12m-4 12 4 4-4 4M20 15v1a4 4 0 0 1-4 4H4"/></svg>',
    lyrics:'<svg class="player-utility-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4.5 6.5h8M4.5 11h6M4.5 15.5h5"/><path d="M17 4.5v10.1a2.35 2.35 0 1 1-1.75-2.27V6.1l4.25-1v7.35"/></svg>',
    stop:'<svg class="player-utility-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="6.5" y="6.5" width="11" height="11" rx="1.7"/></svg>'
  });
  const TRACKS_PAGE_SIZE=500;
  const QUEUE_ROW_HEIGHT_DESKTOP=58;
  const QUEUE_ROW_HEIGHT_MOBILE=54;
  const QUEUE_OVERSCAN=8;
  const queueVirtualState={
    list:null,canvas:null,pool:[],queue:null,order:null,itemType:"",total:0,
    rowHeight:0,poolSize:0,start:0,emptyNode:null,filterQuery:"",sourceOrder:null
  };
  let catalogBootstrapPromise=null;
  let catalogInitPromise=null;
  let catalogSyncPromise=null;
  let catalogKindPromises=new Map();
  const catalogKindRenderSuppressed=new Set();
  let recentTracksPromise=null;
  let catalogCacheDb=null;
  let catalogMeta=null;
  let coverObserver=null;
  let coverGeneration=0;
  let coverObjectUrls=new Set();
  const artworkBlobRequests=new Map();
  let dockArtworkObjectUrl="";
  let dockArtworkHash="";
  let dockArtworkRequestId=0;
  let nowPlayingArtworkObjectUrl="";
  let nowPlayingArtworkHash="";
  let nowPlayingArtworkRequestId=0;
  const esc = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const ARTWORK_MIME_TYPES=new Set(["image/jpeg","image/png","image/webp","image/gif"]);
  function isAndroidNativeShell(){
    return !!(window.FrameAudioAndroid&&typeof window.FrameAudioAndroid.updateMediaMetadata==="function");
  }
  function getArtworkBlob(hashValue){
    const hash=String(hashValue||"").toLowerCase();
    if(!/^[a-f0-9]{64}$/.test(hash))return Promise.resolve(null);
    const existing=artworkBlobRequests.get(hash);
    if(existing)return existing;
    const nativeShell=isAndroidNativeShell();
    let request;
    request=(async()=>{
      if(nativeShell){
        try{
          const cached=await readCachedArtwork(hash);
          if(cached){
            console.debug("[FRAME Audio] Artwork restored from IndexedDB",hash.slice(0,12));
            return cached;
          }
        }catch(error){
          console.warn("[FRAME Audio] Local artwork cache read failed; using network.",error);
        }
      }
      const response=await fetch("/api/artwork/"+hash,{
        credentials:"same-origin",
        cache:nativeShell?"no-store":"force-cache"
      });
      if(!response.ok)return null;
      let blob=await response.blob();
      const mime=String(blob.type||response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
      if(!blob.size||!ARTWORK_MIME_TYPES.has(mime))return null;
      if(blob.type!==mime)blob=blob.slice(0,blob.size,mime);
      if(nativeShell&&blob.size<=2*1024*1024){
        try{
          await writeCachedArtwork(hash,blob);
        }catch(error){
          console.warn("[FRAME Audio] Local artwork cache write failed; current cover remains available.",error);
        }
      }
      return blob;
    })().finally(()=>{
      if(artworkBlobRequests.get(hash)===request)artworkBlobRequests.delete(hash);
    });
    artworkBlobRequests.set(hash,request);
    return request;
  }
  const duration = value => {
    const n=Math.max(0,Math.floor(Number(value||0)/1000)),h=Math.floor(n/3600),m=Math.floor(n%3600/60),s=n%60;
    return h ? h+":"+String(m).padStart(2,"0")+":"+String(s).padStart(2,"0") : m+":"+String(s).padStart(2,"0");
  };
  const longDuration = value => {
    const n=Math.max(0,Math.round(Number(value||0))),h=Math.floor(n/3600),m=Math.floor(n%3600/60);
    return h ? h+" 小時 "+m+" 分" : m ? m+" 分鐘" : n+" 秒";
  };
  function getConfig(){return options.getCredentials?.()||{};}
  function playbackProviderLabel(provider) {
    return ({vps:"VPS Alist",worker:"OpenList Worker","mobile-device":"Mobile Device Alist",local:"區域網路 OpenList"})[String(provider||"vps")] || "OpenList";
  }
  function appendPlaybackLog(message, level="info") {
    const now=new Date();
    const stamp=[String(now.getHours()).padStart(2,"0"),String(now.getMinutes()).padStart(2,"0"),String(now.getSeconds()).padStart(2,"0")].join(":")+"."+String(now.getMilliseconds()).padStart(3,"0");
    const line=stamp+"  "+String(message||"");
    playbackLogEntries.push(line);
    if(playbackLogEntries.length>200)playbackLogEntries.shift();
    const output=$("#playback-log-output");
    if(output){
      const placeholder=output.querySelector(".playback-log-placeholder");
      if(placeholder)placeholder.remove();
      const row=document.createElement("div");
      row.className="playback-log-line";
      row.dataset.level=["success","warning","error"].includes(level)?level:"info";
      row.textContent=line;
      output.append(row);
      while(output.children.length>200)output.firstElementChild.remove();
      output.scrollTop=output.scrollHeight;
    }
    const count=$("#playback-log-count");
    if(count)count.textContent=playbackLogEntries.length+" 筆";
    if(level==="error"){
      const panel=$("#playback-log-panel");
      if(panel)panel.open=true;
    }
  }
  function hidePlaybackConnectionStatus() {
    const node=$("#playback-connection-notice");
    if(!node)return;
    window.clearTimeout(playbackNoticeTimer);
    node.classList.remove("is-visible");
    playbackNoticeTimer=window.setTimeout(()=>{
      if(!node.classList.contains("is-visible"))node.hidden=true;
    },260);
  }
  function setPlaybackConnectionStatus(message,type="connecting",requestId=state.playRequestId,hideAfterMs=0) {
    if(requestId!==state.playRequestId)return;
    const node=$("#playback-connection-notice");
    if(!node)return;
    window.clearTimeout(playbackNoticeTimer);
    node.textContent=String(message||"");
    node.className="playback-connection-notice is-visible"+(type?" is-"+type:"");
    node.hidden=false;
    if(hideAfterMs>0)playbackNoticeTimer=window.setTimeout(hidePlaybackConnectionStatus,hideAfterMs);
  }
  const mediaReadyStateName=value=>["HAVE_NOTHING","HAVE_METADATA","HAVE_CURRENT_DATA","HAVE_FUTURE_DATA","HAVE_ENOUGH_DATA"][Number(value)]||"UNKNOWN";
  const mediaNetworkStateName=value=>["NETWORK_EMPTY","NETWORK_IDLE","NETWORK_LOADING","NETWORK_NO_SOURCE"][Number(value)]||"UNKNOWN";
  function loadPlayerPreferences(){try{const saved=JSON.parse(localStorage.getItem("frame-audio-player-preferences")||"{}");if(PLAY_MODES.includes(saved.playMode))state.playMode=saved.playMode;state.shuffleEnabled=saved.shuffleEnabled===true;}catch{}}
  function savePlayerPreferences(){try{localStorage.setItem("frame-audio-player-preferences",JSON.stringify({playMode:state.playMode,shuffleEnabled:state.shuffleEnabled}));}catch{}}
  function updatePlayerModeButton(){
    const button=$("#player-mode");
    if(!button)return;
    const config={
      sequential:{icon:PLAYER_CONTROL_ICONS.sequential,label:"順序播放"},
      "repeat-one":{icon:PLAYER_CONTROL_ICONS.repeatOne,label:"單曲循環"},
      "repeat-all":{icon:PLAYER_CONTROL_ICONS.repeatAll,label:"列表循環"}
    }[state.playMode]||{icon:PLAYER_CONTROL_ICONS.sequential,label:"順序播放"};
    button.innerHTML=config.icon;
    button.dataset.mode=state.playMode;
    button.title=config.label;
    button.setAttribute("aria-label",config.label);
    button.classList.toggle("active",state.playMode!=="sequential");
    audio.loop=false;
  }
  function updateShuffleButton(){
    const button=$("#player-shuffle");
    if(!button)return;
    button.innerHTML=PLAYER_CONTROL_ICONS.shuffle;
    button.dataset.enabled=String(state.shuffleEnabled);
    button.title=state.shuffleEnabled?"隨機播放：開啟":"隨機播放：關閉";
    button.setAttribute("aria-label",button.title);
    button.setAttribute("aria-pressed",String(state.shuffleEnabled));
    button.classList.toggle("active",state.shuffleEnabled);
  }
  function rebuildShuffleOrder(currentIndex=state.queueIndex){
    const order=state.queue.map((_,index)=>index);
    if(state.shuffleEnabled&&order.length>1){
      const current=order.indexOf(currentIndex);
      if(current>=0)order.splice(current,1);
      for(let i=order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
      if(currentIndex>=0&&currentIndex<state.queue.length)order.unshift(currentIndex);
    }
    state.shuffleOrder=order;
    state.shufflePosition=order.indexOf(currentIndex);
  }

  function attachAudioStartupTiming(media, startedAt, context = {}) {
    const timings = {};
    const listeners = [];
    let timeoutId = 0;
    let cleaned = false;
    let playbackConfirmed = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      for (const [eventName, handler] of listeners) media.removeEventListener(eventName, handler);
      if (timeoutId) clearTimeout(timeoutId);
      if (activeAudioTimingCleanup === cleanup) activeAudioTimingCleanup = null;
    };
    const eventDetail = eventName => {
      const elapsed=Math.round(performance.now()-startedAt);
      const extra=eventName==="loadedmetadata"&&Number.isFinite(media.duration)
        ? "；時長 "+duration(media.duration*1000)
        : "";
      return "HTML5 Audio "+eventName+" · "+elapsed+" ms"+extra+
        " · readyState="+media.readyState+" ("+mediaReadyStateName(media.readyState)+")"+
        " · networkState="+media.networkState+" ("+mediaNetworkStateName(media.networkState)+")";
    };
    const confirmStarted = source => {
      if (playbackConfirmed) return true;
      if (cleaned) return false;
      playbackConfirmed = true;
      const elapsed = Math.round(performance.now() - startedAt);
      if (source === "play-promise") {
        appendPlaybackLog(
          "播放啟動狀態校正 · play() Promise 已成功完成，音訊元素未暫停且已有可播放資料 · readyState="+
          media.readyState+" · networkState="+media.networkState+" · "+elapsed+" ms",
          "success"
        );
      }
      console.info("[FRAME Audio] Audio startup pipeline", {
        ...context,
        ...timings,
        confirmationSource: source,
        totalToPlayingMs: timings.playingMs ?? null,
        totalToConfirmationMs: elapsed
      });
      setPlaybackConnectionStatus("已開始播放 · "+(context.providerLabel||"OpenList"),"success",context.requestId,2200);
      cleanup();
      return true;
    };
    const mark = (eventName, key) => {
      const handler = () => {
        if (timings[key] === undefined) timings[key] = Math.round(performance.now() - startedAt);
        appendPlaybackLog(eventDetail(eventName),eventName==="playing"?"success":"info");
        if (eventName === "playing") confirmStarted("playing-event");
      };
      media.addEventListener(eventName, handler);
      listeners.push([eventName, handler]);
    };
    mark("play", "playEventMs");
    mark("loadstart", "loadStartMs");
    mark("loadedmetadata", "loadedMetadataMs");
    mark("loadeddata", "loadedDataMs");
    mark("canplay", "canPlayMs");
    mark("playing", "playingMs");
    const onWaiting = () => {
      appendPlaybackLog(eventDetail("waiting"),"warning");
      setPlaybackConnectionStatus("音訊串流暫時等待資料…","warning",context.requestId);
    };
    const onStalled = () => {
      appendPlaybackLog(eventDetail("stalled"),"warning");
      setPlaybackConnectionStatus("音訊來源暫時沒有傳送資料…","warning",context.requestId);
    };
    media.addEventListener("waiting",onWaiting);
    media.addEventListener("stalled",onStalled);
    listeners.push(["waiting",onWaiting],["stalled",onStalled]);
    const onError = () => {
      const errorCode=media.error?.code||null;
      const errorMessage=media.error?.message||"瀏覽器未提供更詳細的 MediaError 訊息";
      appendPlaybackLog("HTML5 Audio error · MediaError code="+String(errorCode||"未知")+" · "+errorMessage+
        " · readyState="+media.readyState+" · networkState="+media.networkState,"error");
      setPlaybackConnectionStatus("音訊載入失敗 · MediaError "+String(errorCode||"未知"),"error",context.requestId,10000);
      console.warn("[FRAME Audio] Audio startup pipeline failed", {
        ...context,
        ...timings,
        errorCode,
        errorMessage
      });
      cleanup();
    };
    media.addEventListener("error", onError);
    listeners.push(["error", onError]);
    timeoutId = setTimeout(()=>{
      if(cleaned)return;
      appendPlaybackLog("播放啟動等待超過 60 秒，尚未收到 playing 事件。","warning");
      setPlaybackConnectionStatus("尚未開始播放，請查看頁面最底部的連線日誌。","warning",context.requestId,10000);
      cleanup();
    },60000);
    cleanup.confirmStartedByPlayPromise = () => confirmStarted("play-promise");
    return cleanup;
  }
  function clearNextPreload() {
    state.preloadGeneration += 1;
    const entry = state.preloadEntry;
    state.preloadEntry = null;
    state.preloadAudio = null;
    const warmedAudio = entry?.audio;
    if (warmedAudio) {
      try { warmedAudio.pause(); } catch {}
      try { warmedAudio.removeAttribute("src"); warmedAudio.load(); } catch {}
    }
  }
  function nextQueueIndex(delta = 1) {
    if (!state.queue.length || state.queueIndex < 0 || !state.currentItem) return -1;
    if (state.shuffleEnabled) {
      if (state.shuffleOrder.length !== state.queue.length) rebuildShuffleOrder(state.queueIndex);
      let position = state.shuffleOrder.indexOf(state.queueIndex);
      if (position < 0) {
        rebuildShuffleOrder(state.queueIndex);
        position = state.shufflePosition;
      }
      let targetPosition = position + delta;
      if (targetPosition < 0 || targetPosition >= state.shuffleOrder.length) {
        if (state.playMode !== "repeat-all") return -1;
        if (state.queue.length === 1) return state.queueIndex;
        rebuildShuffleOrder(state.queueIndex);
        targetPosition = delta > 0 ? 1 : state.shuffleOrder.length - 1;
      }
      return state.shuffleOrder[targetPosition] ?? -1;
    }
    let target = state.queueIndex + delta;
    if (delta > 0 && target >= state.queue.length) {
      if (state.playMode !== "repeat-all") return -1;
      target = 0;
    }
    return target >= 0 && target < state.queue.length ? target : -1;
  }
  function maybePreloadNextItem() {
    if (!state.currentItem || audio.paused || state.playMode === "repeat-one") return;
    const durationSeconds = Number.isFinite(audio.duration)
      ? audio.duration
      : Number(state.currentItem.durationMs || 0) / 1000;
    if (!(durationSeconds > 0) || durationSeconds - Number(audio.currentTime || 0) > 30) return;

    const targetIndex = nextQueueIndex(1);
    if (targetIndex < 0 || targetIndex === state.queueIndex) return;
    const item = state.queue[targetIndex];
    if (!item?.id || !pathOf(item)) return;
    if (state.preloadEntry?.itemId === item.id && state.preloadEntry?.path === pathOf(item)) return;

    clearNextPreload();
    const config = getConfig();
    if (!config.connected || !config.storageReady || !config.baseUrl) return;

    const generation = state.preloadGeneration;
    const preloadStartedAt = performance.now();
    const entry = {
      itemId: item.id,
      path: pathOf(item),
      itemType: state.currentItem.itemType,
      generation,
      startedAt: preloadStartedAt,
      fileInfoMs: null,
      bufferReady: false,
      info: null,
      audio: null,
      promise: null
    };
    state.preloadEntry = entry;
    console.info("[FRAME Audio] Next-track preload started", { remainingSeconds: Math.max(0, Math.round(durationSeconds - audio.currentTime)) });

    entry.promise = getOpenListFileInfo({
      baseUrl: config.baseUrl,
      path: entry.path,
      timeoutMs: 180000
    }).then(info => {
      if (state.preloadEntry !== entry || state.preloadGeneration !== generation) return null;
      if (!info || info.is_dir || !info.raw_url) throw new Error("下一首音訊沒有有效的播放網址。");
      entry.info = info;
      entry.fileInfoMs = Math.round(performance.now() - preloadStartedAt);

      const warmedAudio = new Audio();
      warmedAudio.preload = "auto";
      for (const [eventName, milestone] of [["loadedmetadata", "metadata"], ["loadeddata", "data"], ["canplay", "canplay"]]) {
        warmedAudio.addEventListener(eventName, () => {
          if (state.preloadEntry !== entry) return;
          if (milestone === "canplay") entry.bufferReady = true;
          console.info("[FRAME Audio] Next-track buffer", {
            milestone,
            fileInfoMs: entry.fileInfoMs,
            elapsedMs: Math.round(performance.now() - preloadStartedAt),
            readyState: warmedAudio.readyState,
            bufferReady: entry.bufferReady
          });
        }, { once: true });
      }
      warmedAudio.addEventListener("stalled", () => {
        if (state.preloadEntry === entry) {
          console.warn("[FRAME Audio] Next-track buffer stalled", {
            elapsedMs: Math.round(performance.now() - preloadStartedAt),
            readyState: warmedAudio.readyState
          });
        }
      }, { once: true });
      warmedAudio.addEventListener("error", () => {
        if (state.preloadEntry === entry) {
          console.warn("[FRAME Audio] Next-track buffer failed", {
            fileInfoMs: entry.fileInfoMs,
            errorCode: warmedAudio.error?.code || null
          });
        }
      }, { once: true });
      warmedAudio.src = info.raw_url;
      entry.audio = warmedAudio;
      state.preloadAudio = warmedAudio;
      try { warmedAudio.load(); } catch {}
      console.info("[FRAME Audio] Next-track file info ready", {
        fileInfoMs: entry.fileInfoMs,
        sizeBytes: Number(info.size || 0),
        warmedAudio: true,
        transport: "direct-raw-url"
      });
      return info;
    }).catch(error => {
      if (state.preloadEntry === entry && state.preloadGeneration === generation) {
        entry.failed = true;
        console.warn("[FRAME Audio] Next-track preload failed", { message: String(error?.message || error).slice(0, 120) });
      }
      return null;
    });
  }

  function currentLyrics() {
    const item=state.currentItem,raw=Array.isArray(item?.lyrics)?item.lyrics:item?.lyrics?[item.lyrics]:[];
    const parsed=parseSynchronizedLyrics(raw);
    state.lyricsCues=parsed.cues;state.lyricsPlainLines=parsed.plainLines;state.lyricsActiveIndex=-1;
    return parsed;
  }
  function lyricsMarkup(parsed,className="lyrics-line") {
    if(parsed.cues.length)return parsed.cues.map((cue,index)=>'<button class="'+className+'" data-lyric-index="'+index+'" type="button">'+esc(cue.text)+'</button>').join("");
    if(parsed.plainLines.length)return parsed.plainLines.map(line=>'<p class="lyrics-plain-line">'+esc(line)+'</p>').join("");
    return '<div class="lyrics-empty">這首音訊沒有讀到歌詞。<br>若 FLAC 原始標籤含 LRC 時間戳，請單獨重新索引這首歌曲。</div>';
  }
  function renderLyricsPanel() {
    const item=state.currentItem,list=$("#lyrics-list"),title=$("#lyrics-title"),subtitle=$("#lyrics-subtitle"),status=$("#lyrics-status");
    if(!list)return;const parsed=currentLyrics();
    if(title)title.textContent=item?.title||"尚未選擇音訊";
    if(subtitle)subtitle.textContent=item?.subtitle||item?.album||"";
    list.innerHTML=lyricsMarkup(parsed);
    if(status)status.textContent=parsed.cues.length?"同步歌詞 · "+parsed.cues.length+" 個時間點。點擊歌詞可跳轉。":parsed.plainLines.length?"目前讀到的是純文字歌詞，沒有可辨識的時間戳。":"沒有讀到內嵌歌詞。";
    bindLyricsManualScroll(list);
    syncLyricsHighlight({forceScroll:true});
  }
  function animatePlayerControlMove(element, direction) {
    if (!element || typeof element.animate !== "function") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const entering = direction !== "return";
    const frames = entering
      ? [
          { opacity: 0, transform: "translate3d(0,10px,0) scale(.98)" },
          { opacity: 1, transform: "translate3d(0,0,0) scale(1)" }
        ]
      : [
          { opacity: 0, transform: "translate3d(0,7px,0) scale(.985)" },
          { opacity: 1, transform: "translate3d(0,0,0) scale(1)" }
        ];
    try {
      element.animate(frames, {
        duration: entering ? 280 : 240,
        easing: "cubic-bezier(.2,.78,.22,1)",
        fill: "none"
      });
    } catch {}
  }

  function renderNowPlaying() {
    let page=document.querySelector(".now-playing-page");
    if(page?.dataset.closing==="true")return;
    const item=state.currentItem;
    // Keep the original, event-bound controls alive while rebuilding the detail view.
    const transport=$("#player-transport");
    const detailControls=$("#player-detail-controls");
    const transportStartsInDock=transport?.parentElement?.classList.contains("dock-transport-host");
    const controlsStartInDock=detailControls?.parentElement?.classList.contains("dock");
    if(!page){
      page=document.createElement("section");
      page.className="now-playing-page now-playing-enter";
      page.setAttribute("aria-label","正在播放");
      page.addEventListener("animationend",event=>{
        if(event.target===page&&event.animationName==="now-playing-panel-in")page.classList.remove("now-playing-enter");
      });
      // The overlay lives outside the library DOM, so delegate its controls here.
      page.addEventListener("click",handleClick);
      document.body.append(page);
    }
    const pendingNotice=root.querySelector(":scope > .now-playing-notice");
    if(pendingNotice)page.prepend(pendingNotice);
    if(!item){
      page.innerHTML='<div class="now-playing-empty"><button class="secondary" data-action="back-now-playing">⌄ 收起播放器</button><h2>尚未播放音訊</h2><p>從 Music 或 Podcast 選擇內容後，這裡會顯示目前歌曲與同步歌詞。</p></div>';
      const dockTransport=document.querySelector(".dock-transport-host"),dock=document.querySelector(".dock");
      if(transport&&dockTransport)restoreDockTransportToDock(transport,dockTransport);
      if(detailControls&&dock)dock.append(detailControls);
      return;
    }
    const parsed=currentLyrics(),kind=item.itemType==="episode"?"PODCAST":"MUSIC";
    const artist=item.subtitle||item.albumArtist||item.album||"";
    page.innerHTML='<div class="now-playing-topbar">'+
      '<button class="now-playing-back" data-action="back-now-playing" type="button" aria-label="收起正在播放詳情"><svg class="now-playing-back-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="m5.5 7.5 4.5 4.5 4.5-4.5"/></svg><small>收起</small></button>'+
      '<div class="now-playing-topbar-copy"><span class="kicker">NOW PLAYING</span><strong>正在播放</strong></div>'+
      '<span class="now-playing-kind">'+kind+'</span></div>'+
      '<div class="now-playing-main">'+
       '<div class="now-playing-track">'+
        '<div class="now-playing-art" id="now-playing-art"><span>'+esc(String(item.title||"FA").slice(0,1).toUpperCase())+'</span></div>'+
        '<div class="now-playing-track-copy"><span class="kicker">CURRENT TRACK</span><h1>'+esc(item.title||"未命名音訊")+'</h1><p>'+esc(artist)+'</p><div class="now-playing-track-meta"><span>'+kind+'</span><span>'+duration(item.durationMs)+'</span></div></div>'+
        '<div class="now-playing-playback-panel"><div class="now-playing-transport-host"></div><div class="now-playing-tools-host"></div></div>'+
        (item.itemType==="track"&&pathOf(item)&&typeof options.reindexMusic==="function"?'<button class="secondary now-playing-reindex" data-action="reindex-current-lyrics">重新讀取這首歌的標籤</button>':"")+
        '<p class="now-playing-reindex-status" id="now-playing-reindex-status" role="status"></p></div>'+
       '<section class="now-playing-lyrics-panel" aria-label="同步歌詞"><div class="now-playing-lyrics-heading"><span class="kicker">LYRICS</span><span>'+(parsed.cues.length?parsed.cues.length+" 個時間點":parsed.plainLines.length?"純文字歌詞":"尚無歌詞")+'</span></div>'+
        '<div class="now-playing-lyrics-list" id="now-playing-lyrics-list" aria-live="polite">'+lyricsMarkup(parsed,"now-playing-lyric-line")+'</div></section>'+
      '</div>';
    const transportHost=page.querySelector(".now-playing-transport-host");
    const controlsHost=page.querySelector(".now-playing-tools-host");
    if(transport&&transportHost){
      if(transportStartsInDock)reserveDockTransportSlot(transport);
      transportHost.append(transport);
      if(transportStartsInDock)animatePlayerControlMove(transport,"enter");
    }
    if(detailControls&&controlsHost){
      controlsHost.append(detailControls);
      if(controlsStartInDock)animatePlayerControlMove(detailControls,"enter");
    }
    bindLyricsManualScroll($("#now-playing-lyrics-list"));
    syncNowPlayingArtwork(item);syncLyricsHighlight({forceScroll:true,instant:true});
  }
  function closeNowPlaying() {
    if(state.view!=="now-playing")return;
    const page=document.querySelector(".now-playing-page");
    if(!page){void showView(state.lastLibraryView||"music");return;}
    if(page.dataset.closing==="true")return;

    page.dataset.closing="true";
    const currentStyle=getComputedStyle(page);
    const startTransform=currentStyle.transform==="none"?"translate3d(0,0,0)":currentStyle.transform;
    const startOpacity=currentStyle.opacity||"1";
    let finished=false;
    let fallbackTimer=0;
    const finish=()=>{
      if(finished)return;
      finished=true;
      if(fallbackTimer)clearTimeout(fallbackTimer);
      if(state.view==="now-playing")void showView(state.lastLibraryView||"music");
    };

    if(typeof page.animate==="function"){
      page.classList.remove("now-playing-enter");
      const exit=page.animate(
        [{transform:startTransform,opacity:startOpacity},{transform:"translate3d(0,100%,0)",opacity:"0.96"}],
        {duration:390,easing:"cubic-bezier(.55,.06,.68,.19)",fill:"forwards"}
      );
      exit.addEventListener("finish",finish,{once:true});
      fallbackTimer=setTimeout(finish,650);
      return;
    }

    page.classList.remove("now-playing-enter");
    void page.offsetWidth;
    page.classList.add("now-playing-exit");
    page.addEventListener("animationend",event=>{
      if(event.target===page&&event.animationName==="now-playing-panel-out")finish();
    },{once:true});
    fallbackTimer=setTimeout(finish,650);
  }
  function syncNowPlayingArtwork(item) {
    const host=$("#now-playing-art");
    if(!host)return;
    const hash=String(item?.artworkHash||"").toLowerCase();
    if(!/^[a-f0-9]{64}$/.test(hash)){
      nowPlayingArtworkRequestId+=1;
      if(nowPlayingArtworkObjectUrl)URL.revokeObjectURL(nowPlayingArtworkObjectUrl);
      nowPlayingArtworkObjectUrl="";nowPlayingArtworkHash="";
      host.style.backgroundImage="";host.classList.remove("has-artwork");
      const fallback=host.querySelector("span");if(fallback)fallback.hidden=false;
      return;
    }
    if(nowPlayingArtworkHash===hash&&nowPlayingArtworkObjectUrl){
      host.style.backgroundImage="url('"+nowPlayingArtworkObjectUrl+"')";
      host.classList.add("has-artwork");
      const fallback=host.querySelector("span");if(fallback)fallback.hidden=true;
      return;
    }
    const requestId=++nowPlayingArtworkRequestId;
    if(nowPlayingArtworkObjectUrl)URL.revokeObjectURL(nowPlayingArtworkObjectUrl);
    nowPlayingArtworkObjectUrl="";nowPlayingArtworkHash=hash;
    host.style.backgroundImage="";host.classList.remove("has-artwork");
    const fallback=host.querySelector("span");if(fallback)fallback.hidden=false;
    getArtworkBlob(hash)
      .then(blob=>{
        if(!blob||requestId!==nowPlayingArtworkRequestId||state.currentItem?.id!==item.id||state.view!=="now-playing")return;
        nowPlayingArtworkObjectUrl=URL.createObjectURL(blob);
        host.style.backgroundImage="url('"+nowPlayingArtworkObjectUrl+"')";
        host.classList.add("has-artwork");
        const node=host.querySelector("span");if(node)node.hidden=true;
      }).catch(()=>{});
  }
  function bindLyricsManualScroll(list) {
    if(!list||list.dataset.autoFollowBound==="true")return;
    list.dataset.autoFollowBound="true";
    const pauseAutoFollow=()=>{
      const previous=state.lyricsScrollPause.get(list);
      if(previous?.timer)clearTimeout(previous.timer);
      const timer=setTimeout(()=>{
        state.lyricsScrollPause.delete(list);
        if(list.isConnected)syncLyricsHighlight({forceScroll:true,list});
      },5000);
      state.lyricsScrollPause.set(list,{timer,until:Date.now()+5000});
    };
    const pointerMove=event=>{if(event.buttons>0)pauseAutoFollow();};
    list.addEventListener("wheel",pauseAutoFollow,{passive:true});
    list.addEventListener("touchstart",pauseAutoFollow,{passive:true});
    list.addEventListener("touchmove",pauseAutoFollow,{passive:true});
    list.addEventListener("pointerdown",pauseAutoFollow,{passive:true});
    list.addEventListener("pointermove",pointerMove,{passive:true});
    list.addEventListener("keydown",pauseAutoFollow);
  }
  function scrollLyricIntoList(list,line,options={}) {
    if(!list||!line)return;
    const listRect=list.getBoundingClientRect();
    const lineRect=line.getBoundingClientRect();
    const targetTop=Math.max(0,list.scrollTop+lineRect.top-listRect.top-(list.clientHeight-lineRect.height)/2);
    if(options.instant){list.scrollTop=targetTop;return;}
    list.scrollTo({top:targetTop,behavior:"smooth"});
  }
  function syncLyricsHighlight(options={}) {
    if((state.view!=="now-playing"&&!$("#lyrics-dialog")?.open)||!state.lyricsCues.length)return;
    const time=Number(audio.currentTime||0);let low=0,high=state.lyricsCues.length-1,active=-1;
    while(low<=high){const mid=(low+high)>>1;if(state.lyricsCues[mid].time<=time){active=mid;low=mid+1;}else high=mid-1;}
    const activeChanged=active!==state.lyricsActiveIndex;
    state.lyricsActiveIndex=active;
    const lists=[];
    if(state.view==="now-playing")lists.push($("#now-playing-lyrics-list"));
    if($("#lyrics-dialog")?.open)lists.push($("#lyrics-list"));
    for(const list of [...new Set(lists.filter(Boolean))]){
      const current=active>=0?list.querySelector('[data-lyric-index="'+active+'"]'):null;
      const previous=list.querySelector("[data-lyric-index].active");
      if(previous&&previous!==current)previous.classList.remove("active");
      if(current)current.classList.add("active");
      const pause=state.lyricsScrollPause.get(list);
      const manuallyPaused=Number(pause?.until||0)>Date.now();
      const forced=options.forceScroll===true&&(!options.list||options.list===list);
      if(current&&(forced||(activeChanged&&!manuallyPaused))){
        scrollLyricIntoList(list,current,{instant:options.instant===true});
      }
    }
  }
  root.addEventListener("animationend",event=>{
    if(event.target===root&&event.animationName==="library-arrive"){
      root.classList.remove("view-enter");
    }
    if(event.animationName==="detail-arrive"&&event.target instanceof HTMLElement){
      event.target.style.willChange="auto";
    }
  });
  function animateLibraryContent(){
    root.classList.remove("view-enter");
    if(state.view==="now-playing")return;
    void root.offsetWidth;
    root.classList.add("view-enter");
  }
  function openModal(dialog){if(!dialog||dialog.open)return;try{dialog.showModal();}catch{dialog.setAttribute("open","");}}
  async function api(url,init={}) {
    const headers=new Headers(init.headers||{});
    if(init.body&&!headers.has("Content-Type"))headers.set("Content-Type","application/json");
    const response=await fetch(url,{credentials:"same-origin",...init,headers});
    let data={};try{data=await response.json();}catch{}
    if(!response.ok||data.ok===false)throw new Error(data.error||("API HTTP "+response.status));
    return data;
  }
  async function all(url,storeName="",cacheContext=null) {
    const result=[];let cursor=null;
    while(true){
      const sep=url.includes("?")?"&":"?";
      const cursorParam=cursor?"&cursor="+encodeURIComponent(JSON.stringify(cursor)):"";
      const page=await api(url+sep+"limit=500"+cursorParam);
      const items=page.items||[];
      result.push(...items);
      if(cacheContext?.db&&storeName&&items.length){
        try{await putCatalogBatch(cacheContext.db,storeName,items);}
        catch(error){console.warn("[FRAME Audio] IndexedDB page write failed; continuing without local cache.",error);cacheContext.db=null;}
      }
      if(!Array.isArray(page.nextCursor)||!page.nextCursor.length)break;
      cursor=page.nextCursor;
    }
    return result;
  }
  function message(text,type=""){
    if(state.view==="now-playing"){
      const page=document.querySelector(".now-playing-page");
      const host=page||root;
      let notice=host.querySelector(".now-playing-notice");
      if(!notice){
        notice=document.createElement("div");
        notice.className="library-message now-playing-notice";
        host.prepend(notice);
      }
      notice.className="library-message now-playing-notice"+(type?" is-"+type:"");
      notice.textContent=String(text||"");
      return;
    }
    root.innerHTML='<div class="library-message '+(type?"is-"+type:"")+'">'+esc(text)+'</div>';
  }
  function normalizeCatalogCounts(value={}) {
    return {
      tracks:Math.max(0,Number(value.tracks)||0),
      folders:Math.max(0,Number(value.folders)||0),
      shows:Math.max(0,Number(value.shows)||0),
      episodes:Math.max(0,Number(value.episodes)||0)
    };
  }
  function normalizeCatalogRevisions(value={},legacy="") {
    const source=value&&typeof value==="object"?value:{};
    const fallback=String(legacy||"");
    return Object.fromEntries(["tracks","folders","shows","episodes"].map(kind=>[
      kind,String(source[kind]??fallback)
    ]));
  }
  function sameCatalogCounts(a={},b={}) {
    return ["tracks","folders","shows","episodes"].every(key=>Number(a[key]||0)===Number(b[key]||0));
  }
  function applyHomeSnapshot(snapshot) {
    state.homeReady=true;
    state.catalogCounts=normalizeCatalogCounts(snapshot?.counts);
    state.catalogRevision=String(snapshot?.revision||"");
    state.catalogRevisions=normalizeCatalogRevisions(snapshot?.revisions,state.catalogRevision);
    state.recentTracks=Array.isArray(snapshot?.recentTracks)?snapshot.recentTracks:[];
    if(!state.catalogKindsLoaded.shows)state.shows=Array.isArray(snapshot?.shows)?snapshot.shows:[];
  }
  function makeRecentTrackRefs(items) {
    return (Array.isArray(items)?items:[]).slice(0,8).map(item=>({
      id:String(item?.id||item?.item_id||""),
      path:String(item?.file?.path||item?.path||""),
      title:String(item?.title||""),
      recentlyPlayedAt:String(item?.recentlyPlayedAt||item?.updated_at||"")
    })).filter(item=>item.id||item.path);
  }
  function restoreRecentTrackRefs(refs,tracks) {
    const byId=new Map(),byPath=new Map();
    for(const item of tracks||[]){
      const id=String(item?.id||item?.item_id||"");
      const path=String(item?.file?.path||item?.path||"");
      if(id&&!byId.has(id))byId.set(id,item);
      if(path&&!byPath.has(path))byPath.set(path,item);
    }
    return (Array.isArray(refs)?refs:[]).map(ref=>{
      const id=String(ref?.id||ref?.item_id||"");
      const path=String(ref?.path||"");
      const item=(id&&byId.get(id))||(path&&byPath.get(path));
      return item?{...item,recentlyPlayedAt:ref.recentlyPlayedAt||""}:
        {id,path,title:String(ref?.title||path.split("/").pop()||"未命名音訊"),recentlyPlayedAt:ref?.recentlyPlayedAt||""};
    });
  }
  function catalogKindsForView(view) {
    switch(view){
      case "tracks":case "albums":case "album-detail":case "recent":return ["tracks"];
      case "playlists":return state.selectedPlaylistId?["tracks"]:[];
      case "folders":return state.selectedFolder?["folders","tracks"]:["folders"];
      case "shows":return ["shows"];
      case "show-detail":return ["shows","episodes"];
      default:return [];
    }
  }
  function sortCatalogKind(kind,items) {
    if(kind==="tracks")return items.sort(compareTrackFileNames);
    if(kind==="shows")return items.sort((a,b)=>String(a.title||"").localeCompare(String(b.title||""),"zh-Hant"));
    return items;
  }
  function catalogCursorForItem(kind,item) {
    const path=String(item?.file?.path||item?.path||"");
    if(kind==="tracks"||kind==="folders")return path?[path]:null;
    if(kind==="shows"){
      const folderPath=String(item?.folderPath||item?.folder_path||"");
      return folderPath?[String(item?.title||""),folderPath]:null;
    }
    if(kind==="episodes")return path?[
      String(item?.publishedAt||item?.published_at||""),
      String(item?.title||""),
      path
    ]:null;
    return null;
  }
  function compareCatalogCursor(a,b,kind="") {
    const length=Math.min(a?.length||0,b?.length||0);
    const titleIndex=kind==="shows"?0:kind==="episodes"?1:-1;
    const foldNoCase=value=>String(value??"").replace(/[A-Z]/g,char=>char.toLowerCase());
    for(let index=0;index<length;index++){
      let left=String(a[index]??""),right=String(b[index]??"");
      // Match SQLite's built-in NOCASE collation (ASCII letters only).
      if(index===titleIndex){left=foldNoCase(left);right=foldNoCase(right);}
      if(left<right)return -1;
      if(left>right)return 1;
    }
    return (a?.length||0)-(b?.length||0);
  }
  function catalogCursorFromCache(kind,items) {
    let latest=null;
    for(const item of items||[]){
      const candidate=catalogCursorForItem(kind,item);
      if(candidate&&(!latest||compareCatalogCursor(candidate,latest,kind)>0))latest=candidate;
    }
    return latest;
  }
  function parseCatalogCursor(value) {
    if(!value)return null;
    try{
      const parsed=JSON.parse(value);
      return Array.isArray(parsed)&&parsed.every(part=>typeof part==="string")?parsed:null;
    }catch{return null;}
  }
  function mergeCatalogKindItems(kind,current,updates) {
    const map=new Map((current||[]).map(item=>[String(item?.id||""),item]).filter(([id])=>id));
    for(const item of updates||[]){
      const id=String(item?.id||"");
      if(id)map.set(id,item);
    }
    return sortCatalogKind(kind,[...map.values()]);
  }
  function allCatalogKindsLoaded() {
    return ["tracks","folders","shows","episodes"].every(kind=>state.catalogKindsLoaded[kind]);
  }
  function catalogProgressLabel(kind) {
    const progress=state.catalogProgress[kind]||{};
    const count=value=>Math.max(0,Number(value)||0).toLocaleString("zh-Hant");
    const total=progress.total==null?Math.max(0,Number(state.catalogCounts[kind])||0):Number(progress.total)||0;
    const synced=progress.synced==null?(state[kind]?.length||0):progress.synced;
    switch(progress.phase){
      case "local-read":
        return "正在讀取本機快取 · "+count(progress.localLoaded)+" / "+(progress.localTotal==null?"待確認":count(progress.localTotal))+" 首";
      case "cache-check":
        return "本機快取已讀取 "+count(progress.localCount)+" 首 · 正在核對同步進度";
      case "checkpoint":
        return "已恢復 "+count(synced)+" / "+count(total)+" 首 · 正在保存同步進度";
      case "d1-request":
        return "正在向 Cloudflare D1 請求第 "+count(progress.page)+" 批 · 已恢復 "+count(synced)+" / "+count(total)+" 首";
      case "d1-saving":
        return "已收到第 "+count(progress.page)+" 批 · 已恢復 "+count(synced)+" / "+count(total)+" 首 · 正在保存本機快取";
      case "d1-ready":
        return "已恢復 "+count(synced)+" / "+count(total)+" 首 · 準備讀取下一批";
      case "finalizing":
        return "已取得全部 "+count(total)+" 首 · 正在整理排序";
      case "complete":
        return "完整曲庫 · "+count(total||state[kind]?.length||0)+" 首";
      case "error":
        return "同步暫停 · 已保留 "+count(synced)+" / "+count(total)+" 首，可重新進入續讀";
      default:
        return "已載入 "+count(synced)+" / "+count(total)+" 首 · 尚未完成同步";
    }
  }
  function updateCatalogProgressLabel(kind) {
    if(kind!=="tracks"||state.view!=="tracks")return;
    const label=root.querySelector("[data-catalog-progress-header]");
    if(label)label.textContent=catalogProgressLabel(kind)+" · 每頁 "+TRACKS_PAGE_SIZE+" 首";
  }
  function updateCatalogLoadingMessage(kind) {
    if(kind!=="tracks"||state.view!=="tracks")return;
    const notice=root.querySelector(".library-message.catalog-loading");
    if(notice)notice.textContent=catalogProgressLabel(kind);
  }
  function shouldDeferTrackCatalogPaint(kind) {
    return kind==="tracks"&&state.view==="tracks";
  }
  function setCatalogProgress(kind,patch={}) {
    state.catalogProgress[kind]={...(state.catalogProgress[kind]||{}),...patch};
    updateCatalogProgressLabel(kind);
    updateCatalogLoadingMessage(kind);
  }
  async function persistCatalogMeta(progressPatch={}) {
    catalogMeta={
      ...(catalogMeta||{}),
      complete:allCatalogKindsLoaded(),
      revision:String(state.catalogRevision||catalogMeta?.revision||""),
      revisions:normalizeCatalogRevisions(state.catalogRevisions,state.catalogRevision),
      counts:normalizeCatalogCounts(state.catalogCounts),
      syncedAt:Date.now(),
      progress:{...(catalogMeta?.progress||{}),...progressPatch},
      home:{
        ...(catalogMeta?.home||{}),
        recentTrackRefs:makeRecentTrackRefs(state.recentTracks),
        shows:Array.isArray(state.shows)?state.shows.slice(0,6):[]
      }
    };
    if(catalogCacheDb){
      try{await writeCatalogMeta(catalogCacheDb,catalogMeta);}
      catch(error){
        console.warn("[FRAME Audio] Could not save IndexedDB catalogue checkpoint.",error);
        catalogCacheDb=null;
      }
    }
  }
  async function syncArtworkCacheIfNeeded() {
    if (!isAndroidNativeShell()) return 0;
    const revision = String(state.catalogRevision || "");
    if (!revision || String(catalogMeta?.artworkManifestRevision || "") === revision) return 0;

    const result = await api("/api/catalog/manifest?kind=artworks");
    const hashes = result?.artworkHashes;
    if (!Array.isArray(hashes) ||
        hashes.some(value => !/^[a-f0-9]{64}$/i.test(String(value || "")))) {
      throw new Error("伺服器封面清單格式不完整，已保留目前本機封面快取。");
    }
    if (!catalogCacheDb) {
      const cached = await readCatalogCache([]);
      catalogCacheDb = cached?.db || null;
      if (cached?.meta) catalogMeta = cached.meta;
    }
    if (!catalogCacheDb) return 0;

    const activeHashes = [
      state.currentItem?.artworkHash,
      state.currentItem?.coverHash,
      ...(Array.isArray(state.queue) ? state.queue.flatMap(item => [item?.artworkHash, item?.coverHash]) : [])
    ].map(value => String(value || "").toLowerCase()).filter(value => /^[a-f0-9]{64}$/.test(value));
    const keepHashes = [...new Set([...hashes.map(value => String(value).toLowerCase()), ...activeHashes])];
    const removed = await pruneArtworkCache(catalogCacheDb, keepHashes);
    const nextMeta = { ...(catalogMeta || {}), artworkManifestRevision: revision };
    await writeCatalogMeta(catalogCacheDb, nextMeta);
    catalogMeta = nextMeta;
    console.info("[FRAME Audio] Artwork cache synchronized", {
      referenced: hashes.length, retainedForPlayback: activeHashes.length, removed
    });
    return removed;
  }
  async function load(force=false) {
    if(catalogBootstrapPromise)return catalogBootstrapPromise;
    state.busy=true;
    catalogBootstrapPromise=(async()=>{
      let cached=null;
      try{
        cached=await readCatalogCache([]);
        catalogCacheDb=cached?.db||null;
        catalogMeta=cached?.meta||catalogMeta;
        if(catalogMeta){
          if(catalogMeta.legacyRevision==null&&catalogMeta.revision){
            catalogMeta.legacyRevision=String(catalogMeta.revision);
          }
          if(catalogMeta.complete===true)catalogMeta.legacyComplete=true;
        }
      }catch(error){
        console.warn("[FRAME Audio] IndexedDB metadata unavailable; using server homepage.",error);
      }
      if(catalogMeta?.counts){
        state.catalogCounts=normalizeCatalogCounts(catalogMeta.counts);
        state.catalogRevision=String(catalogMeta.revision||"");
        state.catalogRevisions=normalizeCatalogRevisions(catalogMeta.revisions,state.catalogRevision);
        state.recentTracks=restoreRecentTrackRefs(
          catalogMeta.home?.recentTrackRefs||catalogMeta.home?.recentTracks,[]
        );
        if(!state.catalogKindsLoaded.shows&&Array.isArray(catalogMeta.home?.shows)){
          state.shows=catalogMeta.home.shows;
        }
        state.homeReady=true;
        if(state.view==="music")render();
      }
      try{
        const homeSnapshot=await api("/api/catalog/home");
        applyHomeSnapshot(homeSnapshot);
        try {
          await syncArtworkCacheIfNeeded();
        } catch (error) {
          console.warn("[FRAME Audio] Artwork cache manifest sync deferred; existing covers remain available.", error);
        }
        await persistCatalogMeta();
      }catch(error){
        if(!state.homeReady)throw error;
        console.warn("[FRAME Audio] Homepage snapshot refresh failed; showing cached summary.",error);
      }
      if(state.view==="music")render();
    })();
    try{await catalogBootstrapPromise;}
    finally{
      state.busy=false;
      catalogBootstrapPromise=null;
    }
  }
  async function ensureCatalogKind(kind,options={}) {
    const config={
      tracks:{url:"/api/catalog?kind=tracks",store:"tracks"},
      folders:{url:"/api/catalog?kind=folders",store:"folders"},
      shows:{url:"/api/catalog/podcasts?kind=shows",store:"shows"},
      episodes:{url:"/api/catalog/podcasts?kind=episodes",store:"episodes"}
    }[kind];
    if(!config)return;
    if(catalogKindPromises.has(kind)){
      const activePromise=catalogKindPromises.get(kind);
      if(options.renderOnComplete===false)catalogKindRenderSuppressed.add(kind);
      if(!options.force)return activePromise;
      try{await activePromise;}catch{}
      if(catalogKindPromises.has(kind))return catalogKindPromises.get(kind);
    }
    if(state.catalogKindsLoaded[kind]&&!options.force)return;
    const promise=(async()=>{
      const deferTrackPaint=()=>shouldDeferTrackCatalogPaint(kind);
      if(!state.homeReady)await load();
      const startingTotal=Math.max(0,Number(state.catalogCounts[kind])||0);
      setCatalogProgress(kind,{
        phase:"local-read",localLoaded:0,localTotal:null,localCount:0,
        synced:state[kind].length,total:startingTotal,page:0
      });
      let cached=null;
      let firstCacheBatchPainted=false;
      try{
        cached=await readCatalogCache([kind],{
          onBatch:(storeName,batch,info={})=>{
            if(storeName!==kind)return;
            const localLoaded=Math.max(0,Number(info.loaded)||0);
            setCatalogProgress(kind,{
              phase:"local-read",localLoaded,
              localTotal:info.total==null?startingTotal:Math.max(0,Number(info.total)||0),
              localCount:localLoaded,synced:state[kind].length,total:startingTotal
            });
            if(firstCacheBatchPainted||!batch.length)return;
            firstCacheBatchPainted=true;
            state[kind]=mergeCatalogKindItems(kind,state[kind],batch);
            if(catalogKindsForView(state.view).includes(kind)&&!deferTrackPaint())render();
          }
        });
        catalogCacheDb=cached?.db||catalogCacheDb;
        if(cached?.meta)catalogMeta=cached.meta;
      }catch(error){
        console.warn("[FRAME Audio] Could not read local "+kind+" cache.",error);
      }

      const cachedRows=Array.isArray(cached?.[kind])?cached[kind]:[];
      if(options.force){
        if(catalogCacheDb){
          try{await clearCatalogStore(catalogCacheDb,kind);}
          catch(error){console.warn("[FRAME Audio] Could not reset "+kind+" cache.",error);}
        }
        state[kind]=[];
      }else if(cachedRows.length){
        state[kind]=mergeCatalogKindItems(kind,state[kind],cachedRows);
      }
      if(!options.force&&state[kind].length&&catalogKindsForView(state.view).includes(kind)&&!deferTrackPaint()){
        render();
      }

      const savedProgress=catalogMeta?.progress?.[kind]||{};
      const currentRevision=String(state.catalogRevisions?.[kind]||state.catalogRevision||"");
      const savedRevision=String(savedProgress.revision||catalogMeta?.revisions?.[kind]||catalogMeta?.legacyRevision||catalogMeta?.revision||"");
      const cacheCount=cachedRows.length;
      const expectedCount=Math.max(0,Number(state.catalogCounts[kind])||0);
      setCatalogProgress(kind,{
        phase:"cache-check",localCount:cacheCount,localLoaded:cacheCount,
        localTotal:cacheCount,synced:state[kind].length,total:expectedCount
      });
      const revisionChanged=!!(currentRevision&&savedRevision&&currentRevision!==savedRevision);
      const legacyComplete=(catalogMeta?.legacyComplete===true||catalogMeta?.complete===true)&&cacheCount===expectedCount;
      const savedOffset=Math.max(0,Number(savedProgress.offset)||0);
      const savedTotal=Number(savedProgress.total);
      const legacyCursor=!savedProgress.cursor&&savedOffset>0?catalogCursorFromCache(kind,cachedRows):null;
      const savedCursor=parseCatalogCursor(savedProgress.cursor)||legacyCursor;
      const missingResumeCursor=cacheCount>0&&cacheCount<expectedCount&&!savedCursor&&!legacyComplete;
      let reset=options.force===true||revisionChanged||cacheCount>expectedCount||
        (savedProgress.complete===true&&cacheCount!==expectedCount)||
        (Number.isFinite(savedTotal)&&savedTotal!==expectedCount)||
        savedOffset>cacheCount||(savedOffset>0&&!cacheCount)||
        (!!savedProgress.cursor&&!cacheCount)||missingResumeCursor;
      if(reset&&!options.force){
        if(catalogCacheDb){
          try{await clearCatalogStore(catalogCacheDb,kind);}catch{}
        }
        state[kind]=[];
        setCatalogProgress(kind,{
          phase:"cache-check",localCount:0,localLoaded:0,localTotal:cacheCount,
          synced:0,total:expectedCount
        });
      }
      let cursor=reset?null:savedCursor;
      let total=expectedCount;
      if(!reset&&(savedProgress.complete===true||legacyComplete)&&cacheCount===expectedCount){
        state.catalogKindsLoaded[kind]=true;
        state.loaded=allCatalogKindsLoaded();
        setCatalogProgress(kind,{phase:"complete",synced:state[kind].length,total:expectedCount});
        if(options.renderOnComplete!==false&&!catalogKindRenderSuppressed.has(kind)&&catalogKindsForView(state.view).includes(kind))render();
        return;
      }
      state.catalogKindsLoaded[kind]=false;
      let firstPage=true;
      let batchNumber=Math.floor((reset?0:cacheCount)/500)+1;
      const baseProgress={
        ...(catalogMeta?.progress||{}),
        [kind]:{cursor:cursor?JSON.stringify(cursor):"",complete:false,total,revision:currentRevision}
      };
      setCatalogProgress(kind,{
        phase:"checkpoint",synced:state[kind].length,total,localCount:cacheCount
      });
      await persistCatalogMeta(baseProgress);

      while(true){
        let page;
        setCatalogProgress(kind,{
          phase:"d1-request",page:batchNumber,synced:state[kind].length,total
        });
        try{
          const cursorParam=cursor?"&cursor="+encodeURIComponent(JSON.stringify(cursor)):"";
          page=await api(config.url+(config.url.includes("?")?"&":"?")+"limit=500"+cursorParam);
        }catch(error){
          if((kind==="shows"||kind==="episodes")&&/Podcast.*(?:初始化|資料表)|migrations\/0002_podcasts/i.test(String(error?.message||error))){
            state[kind]=[];
            state.catalogCounts[kind]=0;
            state.catalogKindsLoaded[kind]=true;
            await persistCatalogMeta({
              [kind]:{cursor:"",complete:true,total:0,revision:currentRevision}
            });
            state.loaded=allCatalogKindsLoaded();
            return;
          }
          throw error;
        }
        const items=Array.isArray(page.items)?page.items:[];
        total=Math.max(0,Number(page.total)||0);
        state.catalogCounts[kind]=total;
        if(items.length){
          state[kind]=mergeCatalogKindItems(kind,state[kind],items);
          setCatalogProgress(kind,{
            phase:"d1-saving",page:batchNumber,synced:state[kind].length,total
          });
          if(catalogCacheDb){
            try{await putCatalogBatch(catalogCacheDb,kind,items);}
            catch(error){
              console.warn("[FRAME Audio] IndexedDB page write failed; continuing in memory.",error);
              catalogCacheDb=null;
            }
          }
        }
        const nextCursor=Array.isArray(page.nextCursor)&&page.nextCursor.length?page.nextCursor:null;
        if(items.length===0&&nextCursor){
          throw new Error(kind+" 曲庫分頁回傳空資料，已保留目前快取進度，請稍後重試。");
        }
        if(nextCursor&&cursor&&compareCatalogCursor(nextCursor,cursor,kind)<=0){
          throw new Error(kind+" 曲庫同步游標沒有前進，已保留目前快取進度。");
        }
        const complete=!nextCursor;
        await persistCatalogMeta({
          [kind]:{cursor:nextCursor?JSON.stringify(nextCursor):"",complete,total,revision:currentRevision}
        });
        setCatalogProgress(kind,{
          phase:complete?"finalizing":"d1-ready",
          page:batchNumber,synced:state[kind].length,total
        });
        if(firstPage){
          firstPage=false;
          if(catalogKindsForView(state.view).includes(kind)&&!deferTrackPaint())render();
        }
        cursor=nextCursor;
        batchNumber+=1;
        if(complete)break;
      }
      setCatalogProgress(kind,{phase:"finalizing",synced:state[kind].length,total});
      state.catalogKindsLoaded[kind]=true;
      state.loaded=allCatalogKindsLoaded();
      await persistCatalogMeta({
        [kind]:{cursor:"",total,complete:true,revision:currentRevision}
      });
      setCatalogProgress(kind,{phase:"complete",synced:state[kind].length,total});
      if(options.renderOnComplete!==false&&!catalogKindRenderSuppressed.has(kind)&&catalogKindsForView(state.view).includes(kind))render();
      console.info("[FRAME Audio] Catalogue category sync completed",{
        kind,count:state[kind].length,total,indexedDB:!!catalogCacheDb,resumedWithCursor:!!savedCursor
      });
    })().catch(error=>{
      setCatalogProgress(kind,{
        phase:"error",synced:state[kind].length,
        total:Math.max(0,Number(state.catalogCounts[kind])||0)
      });
      console.warn("[FRAME Audio] "+kind+" catalogue load interrupted; saved pages remain available.",error);
      throw error;
    }).finally(()=>{
      catalogKindPromises.delete(kind);
      catalogKindRenderSuppressed.delete(kind);
    });
    catalogKindPromises.set(kind,promise);
    return promise;
  }
  let trackCatalogWarmupScheduled=false;
  function scheduleTrackCatalogWarmup() {
    if(trackCatalogWarmupScheduled||state.catalogKindsLoaded.tracks||catalogKindPromises.has("tracks"))return;
    trackCatalogWarmupScheduled=true;
    const start=()=>{
      trackCatalogWarmupScheduled=false;
      if(state.catalogKindsLoaded.tracks||catalogKindPromises.has("tracks"))return;
      const startedAt=performance.now();
      // Reuse the normal cache-first loader without making the Music home view
      // wait or repaint. It restores all cached track rows into memory, then
      // quietly catches D1 up while the user is browsing the home screen.
      void ensureCatalogKind("tracks",{renderOnComplete:false}).then(()=>{
        console.info("[FRAME Audio] Background all-tracks warm-up ready",{
          count:state.tracks.length,
          total:Math.max(0,Number(state.catalogCounts.tracks)||0),
          elapsedMs:Math.round(performance.now()-startedAt),
          complete:state.catalogKindsLoaded.tracks
        });
      }).catch(error=>{
        console.warn("[FRAME Audio] Background all-tracks warm-up failed; opening All Tracks will retry.",error);
      });
    };
    if(typeof window.requestIdleCallback==="function"){
      window.requestIdleCallback(start,{timeout:1200});
    }else{
      window.setTimeout(start,0);
    }
  }
  async function syncCatalogInBackground() {
    await load();
    const kinds=new Set(catalogKindsForView(state.view));
    if(state.currentItem?.itemType==="track")kinds.add("tracks");
    for(const kind of kinds)state.catalogKindsLoaded[kind]=false;
    await Promise.all([...kinds].map(kind=>ensureCatalogKind(kind)));
  }
  function cover(hash,title,extra="") {
    const letter=esc(String(title||"F").trim().slice(0,1).toUpperCase()||"F");
    return '<div class="media-cover '+extra+'"><span>'+letter+'</span>'+
      (/^[a-f0-9]{64}$/i.test(String(hash||""))?'<img data-art-hash="'+hash+'" alt="" loading="lazy">':"")+'</div>';
  }
  function loadCovers(){
    revokeCovers();
    const generation=coverGeneration;
    const assignImage=img=>{
      if(!root.contains(img))return;
      const hash=String(img.dataset.artHash||"").toLowerCase();
      if(!/^[a-f0-9]{64}$/.test(hash))return;
      img.decoding="async";
      img.loading="lazy";
      const markLoaded=()=>{
        if(root.contains(img))img.parentElement?.classList.add("has-artwork");
      };
      const markFailed=()=>{
        if(root.contains(img))img.parentElement?.classList.remove("has-artwork");
      };
      img.addEventListener("load",markLoaded,{once:true});
      img.addEventListener("error",markFailed,{once:true});
      getArtworkBlob(hash).then(blob=>{
        if(!blob){
          markFailed();
          return;
        }
        const url=URL.createObjectURL(blob);
        if(generation!==coverGeneration||!root.contains(img)){
          URL.revokeObjectURL(url);
          return;
        }
        coverObjectUrls.add(url);
        img.src=url;
        if(img.complete&&img.naturalWidth)markLoaded();
      }).catch(markFailed);
    };
    const images=[...root.querySelectorAll("img[data-art-hash]")];
    if(typeof IntersectionObserver==="undefined"){
      images.forEach(assignImage);
      return;
    }
    coverObserver=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(!entry.isIntersecting)continue;
        const img=entry.target;
        coverObserver?.unobserve(img);
        assignImage(img);
      }
    },{root:null,rootMargin:"480px 0px",threshold:0.01});
    for(const img of images)coverObserver.observe(img);
  }
  function revokeCovers(){
    coverGeneration+=1;
    if(coverObserver){coverObserver.disconnect();coverObserver=null;}
    for(const url of coverObjectUrls)URL.revokeObjectURL(url);
    coverObjectUrls.clear();
  }
  const pathOf=item=>item?.file?.path||item?.path||"";
  const fileNameOf=item=>String(pathOf(item)||"").split("/").pop()||"";
  async function downloadTrack(item) {
    const config=getConfig();
    if(!config.connected||!config.storageReady||!config.baseUrl) {
      throw new Error("請先連線並測試目前活動的 OpenList 來源，再下載歌曲。");
    }
    const path=String(pathOf(item)||"").trim();
    if(!path.startsWith("/")||path.includes(String.fromCharCode(0))||path.split("/").some(part=>part==="."||part==="..")) {
      throw new Error("歌曲檔案路徑不正確，無法下載。");
    }
    const info=await getOpenListFileInfo({baseUrl:config.baseUrl,path,timeoutMs:180000});
    if(!info||info.is_dir)throw new Error("選取的項目不是歌曲檔案。");
    const filename=fileNameOf(item)||String(info.name||"").trim()||"audio";
    if(!info.download_url)throw new Error("目前 OpenList 來源沒有提供可用的原生下載連結。請重新測試連線後再試。");
    let target;
    try{target=new URL(String(info.download_url));}
    catch{throw new Error("OpenList 回傳的下載網址格式不正確。");}
    if(!["http:","https:"].includes(target.protocol)||target.username||target.password)throw new Error("下載網址格式不受支援。");
    const frameName="frame-audio-download-target";
    let frame=document.querySelector('iframe[name="'+frameName+'"]');
    if(!frame){
      frame=document.createElement("iframe");
      frame.name=frameName;
      frame.title="歌曲下載";
      frame.hidden=true;
      frame.tabIndex=-1;
      frame.setAttribute("aria-hidden","true");
      frame.style.cssText="display:none!important;width:0;height:0;border:0";
      document.body.append(frame);
    }
    const link=document.createElement("a");
    link.href=target.href;
    link.download=filename;
    link.target=frameName;
    link.style.position="fixed";
    link.style.left="-10000px";
    document.body.append(link);
    try{link.click();}finally{link.remove();}
  }
  function compareTrackFileNames(a,b){
    const byName=fileNameOf(a).localeCompare(fileNameOf(b),"zh-Hant",{numeric:true,sensitivity:"base"});
    return byName||String(pathOf(a)||"").localeCompare(String(pathOf(b)||""),"zh-Hant",{numeric:true,sensitivity:"base"});
  }
  const artworkOf=item=>item.artwork?.sha256||item.artworkHash||item.artwork_hash||null;
  function playable(item,type) {
    const path=pathOf(item);
    const subtitle=type==="episode"?(item.showTitle||item.subtitle||"") :
      (item.artists?.join(" / ")||item.albumArtist||item.album||"");
    return {...item,itemType:type,path,title:item.title||path.split("/").pop()||"未命名音訊",
      subtitle,artworkHash:artworkOf(item),durationMs:Number(item.durationMs||item.duration_ms||0)};
  }
  function playbackItemRef(item) {
    return [String(item?.id||item?.item_id||""),String(pathOf(item)||"")];
  }
  function displayFolderName(value) {
    const raw=String(value||"").trim();
    return raw.replace(/^\d{2}\s+/u,"").trim()||raw;
  }
  function loadUserPlaylists() {
    let saved=[];try{const parsed=JSON.parse(localStorage.getItem(USER_PLAYLISTS_STORAGE_KEY)||"[]");if(Array.isArray(parsed))saved=parsed;}catch{}
    const cleanRefs=entry=>Array.isArray(entry?.items)?entry.items.map(ref=>({id:String(ref?.id||""),path:String(ref?.path||"")})).filter(ref=>ref.id||ref.path):[];
    const favorites=saved.find(entry=>entry&&entry.id===FAVORITES_PLAYLIST_ID);
    const custom=saved.filter(entry=>entry&&typeof entry==="object"&&String(entry.id||"")!==FAVORITES_PLAYLIST_ID)
      .map(entry=>({id:String(entry.id||"").slice(0,100),name:String(entry.name||"未命名歌單").trim().slice(0,40)||"未命名歌單",items:cleanRefs(entry)})).filter(entry=>entry.id);
    state.playlists=[{id:FAVORITES_PLAYLIST_ID,name:"我喜歡的音樂",builtIn:true,items:cleanRefs(favorites)},...custom];
  }
  function saveUserPlaylists() {
    try{localStorage.setItem(USER_PLAYLISTS_STORAGE_KEY,JSON.stringify(state.playlists.map(entry=>({id:entry.id,name:entry.name,items:entry.items}))));return true;}
    catch{message("歌單無法保存，可能是此瀏覽器的本機儲存空間已滿。","error");return false;}
  }
  function findPlaylist(id){return state.playlists.find(entry=>entry.id===String(id||""))||null;}
  function playlistContainsItem(playlist,item){
    const [id,path]=playbackItemRef(item);
    return playlist.items.some(ref=>(id&&String(ref.id||"")===id)||(path&&String(ref.path||"")===path));
  }
  function togglePlaylistItem(playlist,item,forceAdd=null){
    if(!playlist||!item)return false;
    const [id,path]=playbackItemRef(item);if(!id&&!path)return false;
    const exists=playlistContainsItem(playlist,item),shouldAdd=forceAdd===null?!exists:forceAdd===true;
    if(shouldAdd&&!exists)playlist.items.push({id,path});
    if(!shouldAdd&&exists)playlist.items=playlist.items.filter(ref=>!((id&&String(ref.id||"")===id)||(path&&String(ref.path||"")===path)));
    saveUserPlaylists();syncFavoriteButton(state.currentItem);return shouldAdd;
  }
  function syncFavoriteButton(item=state.currentItem){
    const button=$("#player-favorite-toggle");if(!button)return;
    const available=!!item&&item.itemType==="track";
    const favorites=findPlaylist(FAVORITES_PLAYLIST_ID);
    const included=available&&!!favorites&&playlistContainsItem(favorites,item);
    const label=!available?(item?.itemType==="episode"?"Podcast 單集不加入音樂收藏":"尚未播放歌曲"):
      included?"從「我喜歡的音樂」移除":"加入「我喜歡的音樂」";
    button.disabled=!available;
    button.classList.toggle("is-favorite",included);
    button.setAttribute("aria-pressed",String(included));
    button.setAttribute("aria-label",label);
    button.title=label;
  }
  function createUserPlaylist(name){
    const clean=String(name||"").trim().slice(0,40);if(!clean)throw new Error("請先輸入歌單名稱。");
    if(state.playlists.some(entry=>entry.name.toLocaleLowerCase()===clean.toLocaleLowerCase()))throw new Error("已經有同名歌單，請換一個名稱。");
    const id="playlist-"+(window.crypto?.randomUUID?.()||Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,9));
    const playlist={id,name:clean,items:[]};state.playlists.push(playlist);saveUserPlaylists();return playlist;
  }
  function resolvePlaylistTracks(playlist){
    if(!playlist)return [];
    const byId=new Map(state.tracks.map(item=>[String(item.id||""),item]).filter(([id])=>id));
    const byPath=new Map(state.tracks.map(item=>[String(pathOf(item)||""),item]).filter(([path])=>path));
    const result=[],seen=new Set();
    for(const ref of playlist.items){const item=(ref.id&&byId.get(String(ref.id)))||(ref.path&&byPath.get(String(ref.path)));if(!item)continue;
      const key=String(item.id||pathOf(item));if(seen.has(key))continue;seen.add(key);result.push(item);}
    return result;
  }
  function openPlaylistDialog(item=null){
    const dialog=$("#playlist-picker-dialog");if(!dialog){message("歌單視窗尚未載入，請重新整理頁面。","error");return;}
    state.playlistDialogItem=item||null;
    const title=$("#playlist-picker-title"),track=$("#playlist-picker-track"),list=$("#playlist-picker-list"),input=$("#playlist-new-name"),status=$("#playlist-dialog-status");
    if(title)title.textContent=item?"加入收藏歌單":"建立新歌單";
    if(track){track.hidden=!item;track.textContent=item?"加入歌曲："+String(item.title||pathOf(item).split("/").pop()||"未命名音訊"):"";}
    if(list)list.hidden=!item;if(input)input.value="";
    if(status)status.textContent=item?"選擇一個歌單即可加入或移除這首歌曲。":"建立後，歌單會出現在「收藏歌單」列表中。";
    renderPlaylistPicker();openModal(dialog);window.setTimeout(()=>input?.focus(),40);
  }
  function renderPlaylistPicker(){
    const list=$("#playlist-picker-list");if(!list)return;if(!state.playlistDialogItem){list.replaceChildren();return;}
    list.innerHTML=state.playlists.map(playlist=>{
      const included=playlistContainsItem(playlist,state.playlistDialogItem);
      return '<button type="button" class="playlist-picker-option" data-action="toggle-playlist-membership" data-playlist-id="'+esc(playlist.id)+'" aria-pressed="'+String(included)+'">'+
        '<span class="playlist-picker-icon">'+(playlist.id===FAVORITES_PLAYLIST_ID?"♡":"♫")+'</span>'+
        '<span class="playlist-picker-copy"><strong>'+esc(playlist.name)+'</strong><small>'+playlist.items.length.toLocaleString()+' 首'+(included?" · 已加入，點擊可移除":" · 點擊加入")+'</small></span>'+
        '<span class="playlist-picker-check">'+(included?"✓":"＋")+'</span></button>';
    }).join("");
  }
  function folderTracks(folder){
    const trimSlash=value=>String(value||"").replace(new RegExp("/+$"),"");
    const directory=trimSlash(folder?.path);if(!directory)return [];
    return state.tracks.filter(track=>{const path=trimSlash(pathOf(track));return path===directory||path.startsWith(directory+"/");})
      .sort((a,b)=>String(pathOf(a)||"").localeCompare(String(pathOf(b)||""),"zh-Hant"));
  }
  async function ensureCompleteTrackCatalogForPlayback(expectedView=state.view){
    if(!state.catalogKindsLoaded.tracks)await ensureCatalogKind("tracks");
    if(state.view!==expectedView)return false;
    render();
    return true;
  }
  function findPlaybackItemIndex(items,id,path){
    return (Array.isArray(items)?items:[]).findIndex(item=>
      (id&&String(item?.id||item?.item_id||"")===id)||
      (path&&String(pathOf(item)||"")===path)
    );
  }
  function syncAllTracksQueueAfterLoad(catalogPromise,searchQuery,queueLabel,syncToken){
    void catalogPromise.then(()=>{
      if(syncToken!==state.queueSyncToken)return;
      const currentItem=state.currentItem;
      if(!currentItem||currentItem.itemType!=="track"||state.queueLabel!==queueLabel){
        state.queueSyncPending=false;
        renderPlayerQueue();
        return;
      }
      const currentId=String(currentItem.id||currentItem.item_id||"");
      const currentPath=String(pathOf(currentItem)||"");
      const query=normalizeSearchText(searchQuery);
      const completeQueue=state.tracks.filter(track=>!query||
        normalizeSearchText([track.title,track.album,track.albumArtist,pathOf(track),...(track.artists||[]),...(track.genres||[])].join(" "))
          .includes(query)
      );
      const index=findPlaybackItemIndex(completeQueue,currentId,currentPath);
      if(index<0){
        state.queueSyncPending=false;
        renderPlayerQueue();
        return;
      }
      state.queue=completeQueue.map(track=>({...track}));
      state.queueIndex=index;
      state.queueSyncPending=false;
      if(state.shuffleEnabled)rebuildShuffleOrder(index);
      else{state.shuffleOrder=[];state.shufflePosition=-1;}
      savePlaybackQueueState();
      renderPlayerQueue();
      console.info("[FRAME Audio] Playback queue expanded after catalogue sync",{
        count:state.queue.length,selectedIndex:index,complete:true
      });
    }).catch(error=>{
      if(syncToken!==state.queueSyncToken)return;
      state.queueSyncPending=false;
      renderPlayerQueue();
      appendPlaybackLog("完整歌曲列表同步失敗，播放將維持目前已載入的曲目 · "+(error?.message||error),"warning");
    });
  }
  function syncActiveNavigation(){
    // Navigation reflects the library location, never the type of audio playing.
    // The Now Playing screen keeps the section the user came from.
    const view=state.view==="now-playing"?(state.lastLibraryView||"music"):state.view;
    let active=view;
    if(["shows","show-detail","continue"].includes(view))active="podcasts";
    else if(view==="album-detail")active="albums";
    document.querySelectorAll("#site-sidebar [data-view]").forEach(button=>button.classList.toggle("active",button.dataset.view===active));
  }
  function reserveDockTransportSlot(transport){
    const host=transport?.parentElement;if(!host?.classList.contains("dock-transport-host")||host.querySelector(".dock-transport-placeholder"))return;
    const placeholder=document.createElement("div");placeholder.className="dock-transport-placeholder";placeholder.setAttribute("aria-hidden","true");host.insertBefore(placeholder,transport);
  }
  function restoreDockTransportToDock(transport,host){
    if(!transport||!host)return;const placeholder=host.querySelector(".dock-transport-placeholder");
    if(placeholder)placeholder.replaceWith(transport);else host.append(transport);
  }
  function defaultQueueLabel(type,item) {
    if(type==="episode"){
      const show=state.shows.find(entry=>String(entry.id)===String(item?.showId||""));
      return "Podcast / "+String(item?.showTitle||show?.title||item?.subtitle||"節目");
    }
    if(state.view==="folders"&&state.selectedFolder)return "資料夾 / "+displayFolderName(state.selectedFolder.name||state.selectedFolder.path.split("/").filter(Boolean).pop()||"未命名資料夾");
    if(state.view==="playlists"&&state.selectedPlaylistId){const playlist=findPlaylist(state.selectedPlaylistId);if(playlist)return playlist.id===FAVORITES_PLAYLIST_ID?"我喜歡的音樂":"歌單 / "+playlist.name;}
    if(state.view==="album-detail"&&state.selectedAlbum){
      const album=state.selectedAlbum;
      return "專輯 / "+String(album.title||"未命名專輯")+(album.artist?"（"+album.artist+"）":"");
    }
    if(state.view==="show-detail"){
      const show=state.shows.find(entry=>String(entry.id)===String(state.selectedShowId));
      if(show)return "Podcast / "+String(show.title||"節目");
    }
    if(state.view==="tracks"){
      const query=String(state.search||"").trim();
      return query?"搜尋結果 / "+query:"所有歌曲";
    }
    if(state.view==="recent")return "最近播放";
    if(state.view==="music")return "最近播放的音樂";
    return "所有歌曲";
  }
  function savePlaybackQueueState() {
    if(!state.currentItem||!state.queue.length||state.queueIndex<0||state.queueIndex>=state.queue.length)return;
    const payload={
      version:1,
      itemType:state.currentItem.itemType==="episode"?"episode":"track",
      queueLabel:String(state.queueLabel||"播放列表").slice(0,240),
      currentItem:playbackItemRef(state.currentItem),
      queue:state.queue.map(playbackItemRef),
      queueIndex:state.queueIndex,
      playMode:PLAY_MODES.includes(state.playMode)?state.playMode:"sequential",
      shuffleEnabled:state.shuffleEnabled===true,
      shuffleOrder:state.shuffleEnabled&&state.shuffleOrder.length===state.queue.length?[...state.shuffleOrder]:[],
      playbackRate:Number(state.speed)||1,
      savedAt:Date.now()
    };
    try{localStorage.setItem(PLAYBACK_QUEUE_STORAGE_KEY,JSON.stringify(payload));}
    catch(error){
      try{
        payload.queue=state.queue.map(item=>[String(item?.id||item?.item_id||""),""]);
        payload.shuffleOrder=[];
        localStorage.setItem(PLAYBACK_QUEUE_STORAGE_KEY,JSON.stringify(payload));
      }catch(storageError){console.warn("[FRAME Audio] Could not save playback queue locally",storageError||error);}
    }
  }
  function savePlaybackPosition(force=false,overridePositionMs=null) {
    if(!state.currentItem)return;
    const now=Date.now();
    if(!force&&now-state.lastLocalPositionSaveAt<5000)return;
    const hasOverride=overridePositionMs!==null&&overridePositionMs!==undefined&&Number.isFinite(Number(overridePositionMs));
    const position=hasOverride?Math.max(0,Number(overridePositionMs)):
      audio.src&&Number.isFinite(audio.currentTime)?Math.max(0,audio.currentTime*1000):Math.max(0,Number(state.restorePositionMs)||0);
    const payload={
      version:1,
      itemType:state.currentItem.itemType==="episode"?"episode":"track",
      itemId:String(state.currentItem.id||state.currentItem.item_id||""),
      path:String(pathOf(state.currentItem)||""),
      positionMs:Math.round(position),
      durationMs:Number.isFinite(audio.duration)?Math.round(audio.duration*1000):Number(state.currentItem.durationMs||0)||null,
      playbackRate:Number(state.speed)||1,
      savedAt:now
    };
    try{localStorage.setItem(PLAYBACK_POSITION_STORAGE_KEY,JSON.stringify(payload));state.lastLocalPositionSaveAt=now;}
    catch(error){console.warn("[FRAME Audio] Could not save playback position locally",error);}
  }
  function clearSavedPlaybackState() {
    try{localStorage.removeItem(PLAYBACK_QUEUE_STORAGE_KEY);localStorage.removeItem(PLAYBACK_POSITION_STORAGE_KEY);}catch{}
    state.restoredPlaybackPending=false;
  }
  function restoreSavedPlaybackState() {
    let saved;
    try{saved=JSON.parse(localStorage.getItem(PLAYBACK_QUEUE_STORAGE_KEY)||"null");}catch{return false;}
    if(!saved||saved.version!==1||!["track","episode"].includes(saved.itemType)||!Array.isArray(saved.queue)||!saved.queue.length)return false;
    const type=saved.itemType,catalog=type==="episode"?state.episodes:state.tracks;
    if(!catalog.length)return false;
    const byId=new Map(),byPath=new Map();
    for(const item of catalog){
      const id=String(item?.id||item?.item_id||""),path=String(pathOf(item)||"");
      if(id&&!byId.has(id))byId.set(id,item);
      if(path&&!byPath.has(path))byPath.set(path,item);
    }
    const showTitles=new Map(state.shows.map(show=>[String(show.id),String(show.title||"")]));
    const queue=[],oldToNew=new Map();
    saved.queue.forEach((entry,oldIndex)=>{
      const id=Array.isArray(entry)?String(entry[0]||""):String(entry?.id||"");
      const path=Array.isArray(entry)?String(entry[1]||""):String(entry?.path||"");
      const found=(id&&byId.get(id))||(path&&byPath.get(path));
      if(!found)return;
      const item=type==="episode"&&!found.showTitle?{...found,showTitle:showTitles.get(String(found.showId||""))||found.subtitle||"Podcast"}:{...found};
      oldToNew.set(oldIndex,queue.length);queue.push(item);
    });
    if(!queue.length)return false;
    const queueLabel=String(saved.queueLabel|| (type==="episode"?"Podcast":"所有歌曲")).slice(0,240);
    if(type==="track"&&(queueLabel==="所有歌曲"||queueLabel.startsWith("搜尋結果 / "))){
      const originalQueue=queue.slice();
      const sortedQueue=originalQueue.slice().sort(compareTrackFileNames);
      const sortedIndexByPath=new Map(sortedQueue.map((item,index)=>[String(pathOf(item)||""),index]));
      for(const [oldIndex,queueIndex] of oldToNew){
        oldToNew.set(oldIndex,sortedIndexByPath.get(String(pathOf(originalQueue[queueIndex])||"")));
      }
      queue.splice(0,queue.length,...sortedQueue);
    }
    let restoredIndex=oldToNew.get(Number(saved.queueIndex));
    if(restoredIndex==null){
      const ref=Array.isArray(saved.currentItem)?saved.currentItem:[saved.currentItem?.id,saved.currentItem?.path];
      const id=String(ref?.[0]||""),path=String(ref?.[1]||"");
      restoredIndex=queue.findIndex(item=>(id&&String(item.id||item.item_id||"")===id)||(path&&pathOf(item)===path));
    }
    if(!Number.isInteger(restoredIndex)||restoredIndex<0||restoredIndex>=queue.length)restoredIndex=0;
    state.queue=queue;state.queueIndex=restoredIndex;
    state.queueLabel=queueLabel;
    state.currentItem=playable(queue[restoredIndex],type);state.session=null;
    state.playMode=PLAY_MODES.includes(saved.playMode)?saved.playMode:state.playMode;
    state.shuffleEnabled=saved.shuffleEnabled===true;
    const mappedOrder=Array.isArray(saved.shuffleOrder)?saved.shuffleOrder.map(oldIndex=>oldToNew.get(Number(oldIndex))).filter(Number.isInteger):[];
    const validOrder=mappedOrder.length===queue.length&&new Set(mappedOrder).size===queue.length&&mappedOrder.every(index=>index>=0&&index<queue.length);
    if(state.shuffleEnabled&&validOrder){state.shuffleOrder=mappedOrder;state.shufflePosition=state.shuffleOrder.indexOf(state.queueIndex);}
    else rebuildShuffleOrder(state.queueIndex);
    const rate=Number(saved.playbackRate);
    state.speed=normalizePlayerSpeed(rate);
    const speedSelect=$("#player-speed");if(speedSelect)speedSelect.value=playerSpeedOptionValue(state.speed);
    let position=null;
    try{position=JSON.parse(localStorage.getItem(PLAYBACK_POSITION_STORAGE_KEY)||"null");}catch{}
    const positionMatches=position&&position.version===1&&position.itemType===type&&
      ((String(position.itemId||"")&&String(position.itemId)===String(state.currentItem.id||state.currentItem.item_id||""))||
       (String(position.path||"")&&String(position.path)===pathOf(state.currentItem)));
    state.restorePositionMs=positionMatches&&Number.isFinite(Number(position.positionMs))?Math.max(0,Number(position.positionMs)):0;
    if(positionMatches&&Number.isFinite(Number(position.playbackRate))){
      state.speed=normalizePlayerSpeed(position.playbackRate);
      if(speedSelect)speedSelect.value=playerSpeedOptionValue(state.speed);
    }
    state.restoredPlaybackPending=true;state.lastLocalPositionSaveAt=0;
    updatePlayerModeButton();updateShuffleButton();setDock(state.currentItem);
    $("#player-type").textContent=(type==="episode"?"PODCAST":"MUSIC")+" · 已恢復";
    $("#player-toggle").textContent="▶";
    appendPlaybackLog("已恢復上次播放清單 · "+queue.length.toLocaleString()+" 首 · 目前第 "+(state.queueIndex+1).toLocaleString()+" 首；按播放即可繼續。");
    return true;
  }
  function sectionHead(kicker,title,tail=""){return '<div class="library-section-head"><div><span class="kicker">'+esc(kicker)+'</span><h3>'+esc(title)+'</h3></div>'+tail+'</div>';}
  function stats(cards){return '<div class="summary-grid">'+cards.map(c=>'<div class="summary-card"><span>'+esc(c[0])+'</span><strong>'+esc(c[1])+'</strong></div>').join("")+'</div>';}
  function searchBar(placeholder) {
    return '<div class="library-toolbar"><input id="library-search" class="library-search" type="search" placeholder="'+esc(placeholder)+'" value="'+esc(state.search)+'">'+
      '<span class="library-muted">'+state.tracks.length.toLocaleString()+' 首音樂 · '+state.shows.length.toLocaleString()+' 個節目 · '+state.episodes.length.toLocaleString()+' 集單集</span></div>';
  }
  function trackRows(rows,type="track",queueRows=rows,indexOffset=0,rowOptions={}) {
    state.items=queueRows;state.itemType=type;
    if(!rows.length)return '<div class="library-empty"><div class="library-empty-mark">♫</div><h3>目前沒有項目</h3><p>完成索引後，內容就會出現在這裡。</p></div>';
    return '<div class="media-list'+(rowOptions.hideCover?' podcast-episode-list':'')+'">'+rows.map((raw,i)=>{
      const item=playable(raw,type),itemIndex=indexOffset+i;
      const rowAction=type==="track"?' data-action="play" data-index="'+itemIndex+'"':"";
      const add=type==="track"?'<button class="playlist-add-button" type="button" data-action="open-playlist-picker" data-index="'+itemIndex+'" aria-label="加入收藏歌單" title="加入收藏歌單">＋</button>':"";
      const remove=rowOptions.removeFromPlaylist?'<button class="playlist-remove-button" type="button" data-action="remove-from-playlist" data-index="'+itemIndex+'" aria-label="從歌單移除" title="從這份歌單移除">−</button>':"";
      const episodeMeta=rowOptions.hideCover?[
        Number(raw.seasonNumber)>0?"第 "+Number(raw.seasonNumber)+" 季":"",
        Number(raw.episodeNumber)>0?"第 "+Number(raw.episodeNumber)+" 集":"",
        !(Number(raw.seasonNumber)>0||Number(raw.episodeNumber)>0)&&raw.publishedAt?String(raw.publishedAt).slice(0,10):""
      ].filter(Boolean).join(" · "):"";
      const leading=rowOptions.hideCover
        ?'<span class="podcast-episode-index" aria-hidden="true">'+String(i+1).padStart(2,"0")+'</span>'
        :cover(item.artworkHash,item.title);
      const subtitle=rowOptions.hideCover?episodeMeta:(item.subtitle||item.path);
      return '<article class="media-row'+(rowOptions.hideCover?' podcast-episode-row':'')+'"'+rowAction+'>'+leading+
        '<div class="media-copy"><strong title="'+esc(item.title)+'">'+esc(item.title)+'</strong>'+
        (subtitle?'<span>'+esc(subtitle)+'</span>':"")+
        (type==="track"&&item.album?'<button class="album-link" type="button" data-action="open-track-album" data-index="'+itemIndex+'" title="開啟專輯">'+esc(item.album)+'</button>':"")+
        '</div><span class="media-duration">'+duration(item.durationMs)+'</span><div class="media-row-actions">'+add+remove+'<button class="play-button" type="button" data-action="play" data-index="'+itemIndex+'" aria-label="播放" title="播放">▶</button></div></article>';
    }).join("")+'</div>';
  }
  function renderHome() {
    const recent=state.recentTracks.slice(0,8);
    const recentMarkup=recent.length?albumGroupedTrackRows(recent,recent,0,{preserveTrackOrder:true}):
      '<div class="library-empty"><div class="library-empty-mark">♫</div><h3>還沒有播放紀錄</h3><p>開始播放音樂後，最近播放的歌曲就會出現在這裡。</p></div>';
    if(!recent.length){state.items=[];state.itemType="track";}
    root.innerHTML=stats([["MUSIC TRACKS",state.catalogCounts.tracks.toLocaleString()],["PODCAST SHOWS",state.catalogCounts.shows.toLocaleString()],["PODCAST EPISODES",state.catalogCounts.episodes.toLocaleString()]])+
      sectionHead("RECENTLY PLAYED","最近播放的音樂",'<button class="secondary" data-action="navigate" data-view="recent">查看全部</button>')+
      recentMarkup+
      sectionHead("PODCASTS","你的節目",'<button class="secondary" data-action="navigate" data-view="shows">查看全部</button>')+
      showCards(state.shows.slice(0,6));
    loadCovers();
  }
  async function fetchRecentTrackRows(){
    if(recentTracksPromise)return recentTracksPromise;
    recentTracksPromise=(async()=>{
      const data=await api("/api/listening?view=recent&itemType=track&limit=50");
      const byId=new Map(),byPath=new Map();
      for(const track of state.tracks){
        const id=String(track?.id||track?.item_id||"");
        const path=String(pathOf(track)||"");
        if(id&&!byId.has(id))byId.set(id,track);
        if(path&&!byPath.has(path))byPath.set(path,track);
      }
      state.recentTrackRows=(Array.isArray(data.items)?data.items:[]).map(record=>{
        const id=String(record?.item_id||"");
        const path=String(record?.path||"");
        if(!id||!path)return null;
        const track=byId.get(id)||byPath.get(path);
        return track
          ?{...track,recentlyPlayedAt:String(record.updated_at||"")}
          :{
              id,path,title:String(record.title||fileNameOf({path})||"未命名音訊"),
              albumArtist:String(record.subtitle||""),
              artworkHash:record.artwork_hash||null,
              durationMs:Number(record.duration_ms||0),
              recentlyPlayedAt:String(record.updated_at||"")
            };
      }).filter(Boolean);
      state.recentTrackRowsLoadedAt=Date.now();
    })().finally(()=>{recentTracksPromise=null;});
    return recentTracksPromise;
  }
  function renderRecentTrackRows(){
    const recent=state.recentTrackRows;
    const query=normalizeSearchText(String(state.search||"").trim());
    const visible=recent.filter(track=>!query||
      normalizeSearchText([track.title,track.album,track.albumArtist,track.file?.path,track.path,
        ...(Array.isArray(track.artists)?track.artists:[]),...(Array.isArray(track.genres)?track.genres:[])].join(" "))
        .includes(query));
    root.innerHTML=searchBar("搜尋最近播放的歌曲")+
      sectionHead("RECENTLY PLAYED","最近播放",'<span class="library-muted">'+recent.length.toLocaleString()+' 筆紀錄 · 最新在前</span>')+
      (recent.length
        ?albumGroupedTrackRows(visible,recent,0,{preserveTrackOrder:true})
        :'<div class="library-empty"><div class="library-empty-mark">♫</div><h3>還沒有播放紀錄</h3><p>開始播放音樂後，最近 50 筆歌曲紀錄就會出現在這裡。</p></div>');
    loadCovers();
  }
  async function renderRecentTracks(){
    if(!state.recentTrackRowsLoadedAt){
      root.innerHTML=searchBar("搜尋最近播放的歌曲")+
        sectionHead("RECENTLY PLAYED","最近播放",'<span class="library-muted">正在載入紀錄…</span>')+
        '<div class="library-message">正在讀取最近播放紀錄……</div>';
      await fetchRecentTrackRows();
      if(state.view!=="recent")return;
      renderRecentTrackRows();
      return;
    }
    renderRecentTrackRows();
    if(Date.now()-state.recentTrackRowsLoadedAt>RECENT_TRACKS_CACHE_TTL_MS){
      void fetchRecentTrackRows().then(()=>{
        if(state.view==="recent")renderRecentTrackRows();
      }).catch(error=>{
        console.warn("[FRAME Audio] Recent listening refresh failed; keeping cached rows.",error);
      });
    }
  }
  function albumListArtist(track) {
    const artists=Array.isArray(track?.artists)?track.artists.map(value=>String(value||"").trim()).filter(Boolean):[];
    return artists.join(" / ")||String(track?.albumArtist||"").trim()||"未知藝人";
  }
  function albumListTrackOrder(tracks) {
    const number=value=>{
      const parsed=Number(value);
      return Number.isFinite(parsed)&&parsed>0?parsed:null;
    };
    return [...tracks].sort((a,b)=>{
      const discA=number(a.discNumber)||1,discB=number(b.discNumber)||1;
      if(discA!==discB)return discA-discB;
      const trackA=number(a.trackNumber),trackB=number(b.trackNumber);
      if(trackA!==null&&trackB!==null&&trackA!==trackB)return trackA-trackB;
      if(trackA!==null&&trackB===null)return -1;
      if(trackA===null&&trackB!==null)return 1;
      return compareTrackFileNames(a,b);
    });
  }
  function albumListGroups(rows,offset=0,options={}) {
    const groups=new Map();
    rows.forEach((track,index)=>{
      const rawAlbumName=track.album==null?"":String(track.album);
      const albumTitle=rawAlbumName.trim();
      const albumYear=track.year==null?"":String(track.year);
      // An album is identified only by its exact album-name and year pair.
      // Artists are display metadata, not part of the grouping identity.
      const key=albumTitle
        ?"album:"+JSON.stringify([rawAlbumName,albumYear])
        :"unassigned-track:"+String(track.id||pathOf(track)||offset+index);
      if(!groups.has(key)){
        groups.set(key,{
          key,title:albumTitle||"未分類專輯",
          firstIndex:offset+index,tracks:[]
        });
      }
      groups.get(key).tracks.push(track);
    });
    return [...groups.values()].map(group=>{
      const ordered=options.preserveTrackOrder===true?[...group.tracks]:albumListTrackOrder(group.tracks);
      const years=[...new Set(ordered.map(track=>Number(track.year)).filter(year=>Number.isInteger(year)&&year>0))].sort((a,b)=>a-b);
      const yearLabel=years.length===1?String(years[0]):years.length>1?years[0]+"–"+years[years.length-1]:"";
      const artworkTrack=ordered.find(track=>artworkOf(track))||ordered[0];
      return {
        ...group,
        tracks:ordered,
        artist:albumArtistDisplay(ordered),
        yearLabel,
        artworkHash:artworkOf(artworkTrack)
      };
    }).sort((a,b)=>a.firstIndex-b.firstIndex);
  }
  function syncCurrentTrackHighlight(){
    const current=state.currentItem?.itemType==="track"?state.currentItem:null;
    const activeId=String(current?.id||current?.item_id||"");
    const activePath=String(pathOf(current)||"");
    root.querySelectorAll(".album-track-row[data-track-id],.album-track-row[data-track-path]").forEach(row=>{
      const rowId=String(row.dataset.trackId||"");
      const rowPath=String(row.dataset.trackPath||"");
      const isCurrent=!!((activeId&&rowId===activeId)||(activePath&&rowPath===activePath));
      row.classList.toggle("is-current",isCurrent);
      if(isCurrent)row.setAttribute("aria-current","true");
      else row.removeAttribute("aria-current");
      const status=row.querySelector(".album-track-status");
      if(status){
        const label=isCurrent?"目前播放曲目":"未播放";
        status.setAttribute("aria-label",label);
        status.title=label;
      }
    });
  }
  function albumGroupedTrackRows(rows,queueRows,indexOffset=0,rowOptions={}) {
    state.items=queueRows;
    state.itemType="track";
    if(!rows.length)return '<div class="library-empty"><div class="library-empty-mark">♫</div><h3>目前沒有項目</h3><p>完成索引後，內容就會出現在這裡。</p></div>';
    const activeId=String(state.currentItem?.id||state.currentItem?.item_id||"");
    const activePath=String(pathOf(state.currentItem)||"");
    const groups=rowOptions.groupByAlbum===false?[{
      title:rowOptions.groupTitle||"曲目清單",
      artist:rowOptions.groupArtist||"",
      yearLabel:"",
      artworkHash:artworkOf(rows[0]),
      tracks:rows
    }]:albumListGroups(rows,indexOffset,{preserveTrackOrder:rowOptions.preserveTrackOrder===true});
    const header='<div class="album-track-columns" aria-hidden="true">'+
      '<span>封面</span><span>狀態</span><span>#</span><span>標題</span>'+
      '<span>年份</span><span>藝術家</span><span>評分</span><span>時間</span><span>操作</span></div>';
    const groupMarkup=groups.map(group=>{
      const albumHeading='<div class="album-group-heading"><strong title="'+esc(group.title)+'">'+esc(group.title)+(group.artist?' | '+esc(group.artist):"")+'</strong>'+
        '<span class="album-group-rule"></span><span class="album-group-year">'+esc(group.yearLabel)+'</span></div>';
      const songRows=group.tracks.map((raw,groupIndex)=>{
        const item=playable(raw,"track");
        const queueIndex=queueRows.indexOf(raw);
        const actualIndex=queueIndex>=0?queueIndex:indexOffset+rows.indexOf(raw);
        const current=(activeId&&String(raw.id||raw.item_id||"")===activeId)||(activePath&&pathOf(raw)===activePath);
        const trackNumber=Number(raw.trackNumber);
        const displayNumber=Number.isFinite(trackNumber)&&trackNumber>0?trackNumber:groupIndex+1;
        const discNumber=Number(raw.discNumber);
        const numberLabel=(Number.isFinite(discNumber)&&discNumber>1?String(discNumber).padStart(2,"0")+"-":"")+String(displayNumber).padStart(2,"0");
        const artist=albumListArtist(raw);
        const year=Number(raw.year);
        const yearLabel=Number.isInteger(year)&&year>0?String(year):"";
        const title=item.title||fileNameOf(raw)||"未命名音訊";
        const download='<button class="track-download-button" type="button" data-action="download-track" data-index="'+actualIndex+'" aria-label="下載歌曲" title="下載歌曲"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3v11m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/></svg></button>';
        const add='<button class="playlist-add-button" type="button" data-action="open-playlist-picker" data-index="'+actualIndex+'" aria-label="加入收藏歌單" title="加入收藏歌單">＋</button>';
        const remove=rowOptions.removeFromPlaylist?'<button class="playlist-remove-button" type="button" data-action="remove-from-playlist" data-index="'+actualIndex+'" aria-label="從歌單移除" title="從這份歌單移除">−</button>':"";
        return '<article class="album-track-row'+(current?' is-current':'')+'" data-action="play" data-index="'+actualIndex+'" data-track-id="'+esc(raw.id||raw.item_id||"")+'" data-track-path="'+esc(pathOf(raw))+'"'+
          (current?' aria-current="true"':"")+'>'+
          '<span class="album-track-status" aria-label="'+(current?'目前播放曲目':'未播放')+'" title="'+(current?'目前播放曲目':'未播放')+'"></span>'+
          '<span class="album-track-number">'+esc(numberLabel)+'</span>'+
          '<span class="album-track-title" title="'+esc(title)+'"><strong>'+esc(title)+'</strong><small class="album-track-artist-inline">'+esc(artist)+'</small></span>'+
          '<span class="album-track-year">'+esc(yearLabel)+'</span>'+
          '<span class="album-track-artist" title="'+esc(artist)+'">'+esc(artist)+'</span>'+
          '<span class="album-track-rating" title="尚未設定評分" aria-label="尚未設定評分">☆☆☆☆☆</span>'+
          '<span class="album-track-duration">'+esc(duration(item.durationMs))+'</span>'+
          '<span class="album-track-actions">'+download+add+remove+'<button class="play-button" type="button" data-action="play" data-index="'+actualIndex+'" aria-label="播放" title="播放">▶</button></span>'+
          '</article>';
      }).join("");
      return '<section class="album-track-group">'+albumHeading+
        '<div class="album-group-body">'+cover(group.artworkHash,group.title,"album-group-cover")+
        '<div class="album-track-rows">'+songRows+'</div></div></section>';
    }).join("");
    return '<div class="album-track-library">'+header+groupMarkup+'</div>';
  }
  function renderTracks() {
    const q=normalizeSearchText(state.search);
    const rows=state.tracks.filter(t=>!q||normalizeSearchText([t.title,t.album,t.albumArtist,t.file?.path,...(t.artists||[]),...(t.genres||[])].join(" ")).includes(q));
    const pageCount=Math.max(1,Math.ceil(rows.length/TRACKS_PAGE_SIZE));
    state.trackPage=Math.max(0,Math.min(pageCount-1,Number(state.trackPage)||0));
    const page=state.trackPage,start=page*TRACKS_PAGE_SIZE;
    const visibleRows=rows.slice(start,start+TRACKS_PAGE_SIZE);
    const complete=state.catalogKindsLoaded.tracks;
    const knownTotal=Math.max(rows.length,Number(state.catalogCounts.tracks)||0);
    const cachedTrackCount=state.tracks.length;
    const pageControls=!complete
      ?'<div class="library-pagination library-pagination-single">目前先顯示已恢復的歌曲；完整同步後會自動整理排序'+(state.search?' · 篩選結果 '+rows.length.toLocaleString()+' 首':'')+'</div>'
      :rows.length>TRACKS_PAGE_SIZE
        ?'<nav class="library-pagination" aria-label="歌曲分頁">'+
          '<button class="secondary" type="button" data-action="tracks-page" data-page="'+(page-1)+'"'+(page===0?' disabled':'')+'>上一頁</button>'+
          '<span>第 '+(page+1)+' / '+pageCount+' 頁 · '+(start+1)+'–'+Math.min(start+visibleRows.length,rows.length)+' / '+rows.length.toLocaleString()+' 首</span>'+
          '<button class="secondary" type="button" data-action="tracks-page" data-page="'+(page+1)+'"'+(page>=pageCount-1?' disabled':'')+'>下一頁</button></nav>'
        :'<div class="library-pagination library-pagination-single">完整曲庫 · '+rows.length.toLocaleString()+' 首</div>';
    const countLabel=complete?rows.length.toLocaleString()+" 首":catalogProgressLabel("tracks");
    root.innerHTML=searchBar("搜尋曲名、歌手、專輯或路徑")+
      sectionHead("ALL TRACKS","所有歌曲",'<span class="library-muted" data-catalog-progress-header>'+countLabel+' · 每頁 '+TRACKS_PAGE_SIZE+' 首</span>')+
      albumGroupedTrackRows(visibleRows,rows,start)+pageControls;
    loadCovers();
  }
  function albumArtistDisplay(tracks) {
    const albumArtists=[...new Set(tracks.map(t=>String(t.albumArtist||"").trim()).filter(Boolean))];
    const trackArtists=[...new Set(tracks.flatMap(t=>(t.artists||[]).map(a=>String(a||"").trim())).filter(Boolean))];
    const artists=albumArtists.length===1?albumArtists:[...new Set([...albumArtists,...trackArtists])];
    if(!artists.length)return "未知藝人";
    return artists.length>3?artists.slice(0,2).join(" / ")+" 等 "+artists.length+" 位藝人":artists.join(" / ");
  }
  function normalizeAlbumName(value) {
    return String(value||"")
      .normalize("NFKC")
      .replace(/[\p{Cf}\u034F\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu,"")
      .replace(/[\s\u00A0]+/gu," ")
      .trim()
      .normalize("NFC")
      .toLocaleLowerCase();
  }
  function displayAlbumTagVariant(value) {
    return Array.from(String(value||"")).map(char=>{
      const codePoint=char.codePointAt(0);
      if(/[\p{Cf}\u034F\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/u.test(char)||(/\s/u.test(char)&&char!==" ")){
        return "[U+"+codePoint.toString(16).toUpperCase().padStart(4,"0")+"]";
      }
      return char;
    }).join("");
  }
  function albumReindexMatchKey(value) {
    return normalizeAlbumName(value).replace(/[\p{P}\p{S}\p{M}\p{C}\s]/gu,"");
  }
  function trackArtistKeys(track) {
    return [track.albumArtist,...(track.artists||[])]
      .map(value=>normalizeAlbumName(value))
      .filter(Boolean);
  }
  function renderAlbums() {
    const map=new Map();
    for(const track of state.tracks){
      const rawName=String(track.album||"").trim();
      const normalizedName=normalizeAlbumName(rawName);
      const name=rawName||"未分類專輯";
      const trackArtist=String(track.albumArtist||"").trim()||(track.artists||[]).join(" / ")||"未知藝人";
      const key=normalizedName?"album:"+normalizedName:"unknown:"+normalizeAlbumName(trackArtist);
      if(!map.has(key))map.set(key,{title:name,tracks:[],albumNameVariants:new Set()});
      const album=map.get(key);
      album.tracks.push(track);
      if(rawName)album.albumNameVariants.add(rawName);
    }
    const query=normalizeSearchText(state.search);
    const albums=[...map.values()].map(album=>({...album,artist:albumArtistDisplay(album.tracks),albumNameVariants:[...album.albumNameVariants]}))
      .filter(a=>!query||normalizeSearchText([a.title,a.artist].join(" ")).includes(query))
      .sort((a,b)=>a.title.localeCompare(b.title,"zh-Hant"));
    const duplicateCandidates=new Map();
    for(const album of albums){
      if(!album.albumNameVariants.length)continue;
      const diagnosticKey=normalizeAlbumName(album.title).replace(/[\p{P}\p{S}\s]/gu,"");
      if(!diagnosticKey)continue;
      if(!duplicateCandidates.has(diagnosticKey))duplicateCandidates.set(diagnosticKey,[]);
      duplicateCandidates.get(diagnosticKey).push(album);
    }
    const albumsWithDiagnostics=albums.map(album=>{
      const diagnosticKey=normalizeAlbumName(album.title).replace(/[\p{P}\p{S}\s]/gu,"");
      const candidates=duplicateCandidates.get(diagnosticKey)||[];
      return {...album,possibleDuplicates:candidates.filter(candidate=>candidate!==album)};
    });
    state.items=albumsWithDiagnostics;state.itemType="album";
    root.innerHTML=searchBar("搜尋專輯或專輯藝人")+sectionHead("ALBUMS","專輯",'<span class="library-muted">'+albumsWithDiagnostics.length+' 張</span>')+
      '<div class="media-card-grid">'+albumsWithDiagnostics.slice(0,300).map((a,i)=>'<button class="media-card" data-action="open-album" data-index="'+i+'">'+
      cover(artworkOf(a.tracks[0]),a.title,"media-card-cover")+'<strong>'+esc(a.title)+'</strong><span>'+esc(a.artist)+'</span><small>'+a.tracks.length+' 首</small></button>').join("")+'</div>';
    loadCovers();
  }
  function albumRefreshTargetCount(album) {
    const albumKey=albumReindexMatchKey(album?.title);
    if(!albumKey)return album?.tracks?.length||0;
    const artistKeys=new Set((album?.tracks||[]).flatMap(trackArtistKeys));
    return state.tracks.filter(track=>
      albumReindexMatchKey(track.album)===albumKey &&
      (!artistKeys.size||trackArtistKeys(track).some(key=>artistKeys.has(key))) &&
      Boolean(pathOf(track))
    ).length;
  }
  async function refreshAlbumMetadata() {
    const album=state.selectedAlbum;
    if(!album)return;
    const albumKey=albumReindexMatchKey(album.title);
    const artistKeys=new Set((album.tracks||[]).flatMap(trackArtistKeys));
    const targets=state.tracks.filter(track=>
      albumReindexMatchKey(track.album)===albumKey &&
      (!artistKeys.size||trackArtistKeys(track).some(key=>artistKeys.has(key))) &&
      Boolean(pathOf(track))
    );
    const status=$("#album-reindex-status");
    const button=root.querySelector('[data-action="refresh-album-metadata"]');
    if(!targets.length){if(status){status.hidden=false;status.textContent="找不到可重新讀取的曲目。";}return;}
    if(typeof options.reindexMusic!=="function"){if(status){status.hidden=false;status.textContent="目前無法啟動單曲索引。";}return;}
    const credentials=getConfig();
    if(!credentials.connected||!credentials.storageReady){
      if(status){status.hidden=false;status.textContent="請先連接 VPS Alist，並測試 Cloudflare D1 / R2。";}
      return;
    }
    const approved=window.confirm(
      "準備重新讀取 "+targets.length+" 首同名／疑似同名歌曲的音訊標籤，並更新 Cloudflare D1 索引。"+
      "\n原始音訊不會修改；封面會沿用 R2 去重保存。"+
      "\n\n要繼續嗎？"
    );
    if(!approved)return;
    if(button)button.disabled=true;
    if(status){status.hidden=false;status.textContent="正在準備重新讀取 "+targets.length+" 首歌曲……";}
    let succeeded=0;
    const failures=[];
    for(let index=0;index<targets.length;index++){
      const track=targets[index];
      if(status)status.textContent="重新讀取 "+(index+1)+"/"+targets.length+"："+(track.title||pathOf(track));
      const result=await options.reindexMusic(pathOf(track));
      if(result?.ok)succeeded++;
      else failures.push({path:pathOf(track),error:result?.error||"索引失敗"});
    }
    const summary="完成：成功更新 "+succeeded+" / "+targets.length+" 首。"+
      (failures.length?"\n失敗 "+failures.length+" 首：\n"+failures.slice(0,5).map(item=>item.path+"（"+item.error+"）").join("\n"):"");
    state.selectedAlbum=null;
    state.view="albums";
    await refresh();
    const notice=document.createElement("div");
    notice.className="library-message "+(failures.length?"is-error":"is-success");
    notice.textContent=summary;
    root.prepend(notice);
  }
  function orderedAlbumTracks(tracks) {
    const order = value => {
      const number = Number(value);
      return Number.isFinite(number) && number > 0 ? number : Number.MAX_SAFE_INTEGER;
    };
    return [...(tracks || [])].sort((a,b) =>
      order(a.discNumber)-order(b.discNumber) ||
      order(a.trackNumber)-order(b.trackNumber) ||
      String(a.title||"").localeCompare(String(b.title||""),"zh-Hant")
    );
  }
  function renderAlbumDetail() {
    let album=state.selectedAlbum;
    if(!album){state.view="albums";renderAlbums();return;}
    const albumNames=[...new Set([album.title,...(album.albumNameVariants||[])].map(normalizeAlbumName).filter(Boolean))];
    const catalogTracks=albumNames.length
      ?state.tracks.filter(track=>albumNames.includes(normalizeAlbumName(track.album))):[];
    const tracks=orderedAlbumTracks(catalogTracks.length?catalogTracks:(album.tracks||[]));
    if(catalogTracks.length){
      album={...album,tracks,artist:albumArtistDisplay(tracks),
        albumNameVariants:[...new Set(tracks.map(track=>String(track.album||"").trim()).filter(Boolean))]};
      state.selectedAlbum=album;
    }
    const years=[...new Set(tracks.map(t=>Number(t.year)).filter(y=>Number.isInteger(y)&&y>0))];
    const yearLabel=years.length===1?String(years[0]):"";
    const totalDuration=tracks.reduce((sum,t)=>sum+Math.max(0,Number(t.durationMs)||0),0);
    const details=[yearLabel,tracks.length+" 首歌曲",duration(totalDuration)].filter(Boolean).join(" · ");
    const tagVariants=album.albumNameVariants||[];
    const tagDiagnostic=tagVariants.length>1
      ?'<details class="album-tag-diagnostic"><summary>已合併 '+tagVariants.length+' 種專輯標籤寫法</summary><ul>'+tagVariants.map(value=>'<li><code>'+esc(displayAlbumTagVariant(value))+'</code></li>').join("")+'</ul></details>'
      :"";
    const possibleDuplicates=album.possibleDuplicates||[];
    const duplicateDiagnostic=possibleDuplicates.length
      ?'<details class="album-tag-diagnostic"><summary>另有 '+possibleDuplicates.length+' 組可能重複的專輯（尚未自動合併）</summary><ul>'+possibleDuplicates.map(candidate=>'<li>'+esc(candidate.title)+' · '+esc(candidate.artist)+' · '+candidate.tracks.length+' 首'+(candidate.albumNameVariants.length?' · '+candidate.albumNameVariants.map(value=>esc(displayAlbumTagVariant(value))).join(" / "):"")+'</li>').join("")+'</ul></details>'
      :"";
    root.innerHTML='<button class="back-link" data-action="back-albums">← 所有專輯</button>'+
      '<div class="show-detail album-detail">'+cover(artworkOf(tracks[0]),album.title,"show-detail-cover")+
      '<div><span class="kicker">ALBUM</span><h3>'+esc(album.title)+'</h3><p>'+esc(album.artist||"未知歌手")+'</p>'+
      '<span class="library-muted">'+esc(details)+'</span>'+tagDiagnostic+duplicateDiagnostic+
      '<div class="album-detail-actions"><button class="primary" data-action="play-album">▶ 播放整張專輯</button>'+
      '<button class="secondary" data-action="refresh-album-metadata">重新讀取同名專輯標籤（'+albumRefreshTargetCount(album)+' 首）</button></div>'+
      '<p class="library-muted" id="album-reindex-status" hidden></p></div></div>'+
      sectionHead("TRACK LIST","曲目清單",'<span class="library-muted">'+tracks.length+' 首</span>')+
      albumGroupedTrackRows(tracks,tracks);
    loadCovers();
  }

  function openAlbumFromTrack(track){
    const key=normalizeAlbumName(track?.album);if(!key)return;
    const tracks=state.tracks.filter(item=>normalizeAlbumName(item.album)===key);
    if(!tracks.length)return;
    state.selectedAlbum={
      title:String(track.album),tracks,artist:albumArtistDisplay(tracks),
      albumNameVariants:[...new Set(tracks.map(item=>String(item.album||"").trim()).filter(Boolean))],
      possibleDuplicates:[]
    };
    state.view="album-detail";renderAlbumDetail();animateLibraryContent();
  }
  function renderArtists() {
    const map=new Map();
    for(const t of state.tracks){for(const artist of (t.artists?.length?t.artists:[t.albumArtist||"未知藝人"])){if(!map.has(artist))map.set(artist,[]);map.get(artist).push(t);}}
    const query=normalizeSearchText(state.search);
    const artists=[...map.entries()].filter(([name])=>!query||normalizeSearchText(name).includes(query)).sort((a,b)=>a[0].localeCompare(b[0],"zh-Hant"));
    state.items=artists;state.itemType="artist";
    root.innerHTML=searchBar("搜尋歌手")+sectionHead("ARTISTS","歌手",'<span class="library-muted">'+artists.length+' 位</span>')+
      '<div class="media-card-grid">'+artists.slice(0,300).map(([name,tracks],i)=>'<button class="artist-card" data-action="play-group" data-index="'+i+'"><span class="artist-avatar">'+esc(name.slice(0,1))+'</span><strong>'+esc(name)+'</strong><small>'+tracks.length+' 首</small></button>').join("")+'</div>';
  }
  function renderFolders() {
    let rootPath="";
    try {
      const configured=options.getMusicRootPath?.();
      if(typeof configured==="string"&&configured.startsWith("/"))rootPath=configured.replace(/\/+$/,"")||"/";
    } catch {}
    if(!rootPath) {
      const roots=[...new Set(state.folders.map(folder=>String(folder.rootPath||"")).filter(path=>path.startsWith("/")))];
      roots.sort((a,b)=>a.localeCompare(b,"zh-Hant"));
      rootPath=roots[0]||"";
    }

    const prefix=rootPath==="/"?"/":rootPath?rootPath+"/":"";
    const isFirstLevel=path=>{
      const normalized=String(path||"").replace(/\/+$/,"");
      if(!prefix||!normalized.startsWith(prefix))return false;
      const relative=normalized.slice(prefix.length);
      return !!relative&&!relative.includes("/");
    };

    // Keep saved folder records (including empty folders), then use indexed track
    // paths to recover first-level folders if an older scan missed folder metadata.
    const foldersByPath=new Map();
    for(const folder of state.folders){
      const path=String(folder.path||"").replace(/\/+$/,"");
      if(!isFirstLevel(path))continue;
      if(folder.rootPath&&folder.rootPath!==rootPath)continue;
      foldersByPath.set(path,{...folder,path,rootPath:folder.rootPath||rootPath});
    }

    const derivedByPath=new Map();
    let tracksUnderRoot=0;
    for(const track of state.tracks){
      const trackPath=String(track.file?.path||track.path||"").replace(/\/+$/,"");
      if(!prefix||!trackPath.startsWith(prefix))continue;
      tracksUnderRoot+=1;
      let folderPath=trackPath.slice(0,trackPath.lastIndexOf("/"))||"/";
      let direct=true;
      while(folderPath!==rootPath&&folderPath.startsWith(prefix)){
        let stats=derivedByPath.get(folderPath);
        if(!stats){
          stats={path:folderPath,name:folderPath.slice(folderPath.lastIndexOf("/") + 1),directTrackCount:0,recursiveTrackCount:0};
          derivedByPath.set(folderPath,stats);
        }
        stats.recursiveTrackCount+=1;
        if(direct)stats.directTrackCount+=1;
        direct=false;
        const slash=folderPath.lastIndexOf("/");
        const parent=slash<=0?"/":folderPath.slice(0,slash);
        if(parent===folderPath)break;
        folderPath=parent;
      }
    }

    let recoveredCount=0;
    for(const [path,stats] of derivedByPath){
      if(!isFirstLevel(path))continue;
      const saved=foldersByPath.get(path);
      if(!saved)recoveredCount+=1;
      foldersByPath.set(path,{
        ...(saved||{}),
        path,
        name:saved?.name||stats.name,
        rootPath,
        directTrackCount:Math.max(Number(saved?.directTrackCount||0),stats.directTrackCount),
        recursiveTrackCount:Math.max(Number(saved?.recursiveTrackCount||0),stats.recursiveTrackCount)
      });
    }

    const query=normalizeSearchText(state.search);
    const folders=[...foldersByPath.values()]
      .filter(folder=>!query||normalizeSearchText([folder.name,folder.path].join(" ")).includes(query))
      .sort((a,b)=>String(a.name||"").localeCompare(String(b.name||""),"zh-Hant"));
    state.items=folders;state.itemType="folder";
    const countLabel='<span class="library-muted">'+folders.length+' 個根目錄資料夾'+
      (recoveredCount?' · 已依曲目路徑補齊 '+recoveredCount+' 個':'')+'</span>';
    const emptyTitle=!rootPath?"尚未取得 Music 根目錄":
      tracksUnderRoot?"目前沒有可列出的第一層資料夾":"尚未找到已索引的 Music 子資料夾";
    const emptyText=!rootPath?"請先設定 Music 根目錄並完成一次掃描。":
      tracksUnderRoot
        ?"D1 已收錄 "+tracksUnderRoot+" 首位於此根目錄下的歌曲，但目前沒有子資料夾紀錄。若歌曲都直接放在根目錄，這裡不會列出單曲。"
        :"這裡只列出 Music 根目錄下的第一層資料夾。完成掃描後，會優先讀取資料夾索引，並在索引缺漏時依 D1 已收錄歌曲的路徑補足。";
    const empty='<div class="library-empty"><div class="library-empty-mark">▰</div><h3>'+
      emptyTitle+'</h3><p>'+emptyText+(rootPath?'<br>'+esc(rootPath):"")+'</p></div>';
    root.innerHTML=searchBar("搜尋根目錄資料夾")+sectionHead("MUSIC FOLDERS","資料夾歌單",countLabel)+
      (folders.length?'<div class="folder-grid">'+folders.slice(0,500).map((folder,index)=>
        '<button class="folder-card" data-action="open-folder" data-index="'+index+'"><span>▰</span><strong>'+
        esc(displayFolderName(folder.name))+'</strong><small>'+Number(folder.recursiveTrackCount??folder.directTrackCount??0)+
        ' 首歌曲</small><em>'+esc(folder.path)+'</em></button>').join("")+'</div>':empty);
  }
  function renderFolderDetail(){
    const folder=state.selectedFolder;if(!folder){renderFolders();return;}
    const tracks=folderTracks(folder);state.items=tracks;state.itemType="track";
    const name=displayFolderName(folder.name||folder.path.split("/").filter(Boolean).pop()||"未命名資料夾");
    const play=tracks.length?'<button class="primary" type="button" data-action="play-folder">▶ 播放全部</button>':"";
    root.innerHTML='<button class="back-link" type="button" data-action="back-folders">← 返回資料夾歌單</button>'+
      sectionHead("FOLDER CONTENTS",name,'<span class="library-muted">'+tracks.length.toLocaleString()+' 首歌曲</span>')+
      '<div class="playlist-detail-toolbar">'+play+'<span class="library-muted">包含此資料夾內的子資料夾歌曲</span></div>'+
      (tracks.length?albumGroupedTrackRows(tracks,tracks):'<div class="library-empty"><div class="library-empty-mark">▰</div><h3>這個資料夾目前沒有已索引歌曲</h3><p>完成音樂索引後，這裡就會列出目前資料夾內的所有曲目。</p></div>');
    loadCovers();
  }
  function renderPlaylists(){
    state.items=state.playlists;state.itemType="playlist";
    const cards=state.playlists.map(playlist=>{
      const favorites=playlist.id===FAVORITES_PLAYLIST_ID;
      return '<button class="playlist-card'+(favorites?" playlist-card-favorites":"")+'" type="button" data-action="open-playlist" data-playlist-id="'+esc(playlist.id)+'">'+
        '<span class="playlist-card-icon">'+(favorites?"♡":"♫")+'</span><strong>'+esc(playlist.name)+'</strong>'+
        '<small>'+playlist.items.length.toLocaleString()+' 首歌曲</small><em>'+(favorites?"預設收藏歌單":"自訂歌單")+'</em></button>';
    }).join("");
    root.innerHTML=sectionHead("YOUR PLAYLISTS","收藏歌單",'<button class="primary" type="button" data-action="open-playlist-creator">＋ 新增歌單</button>')+
      '<p class="library-description">歌曲列右側的「＋」可以加入或移出歌單。「我喜歡的音樂」固定置頂，你建立的歌單會依建立順序排列。</p>'+
      '<div class="playlist-grid">'+cards+'</div>';
  }
  function renderPlaylistDetail(){
    const playlist=findPlaylist(state.selectedPlaylistId);if(!playlist){state.selectedPlaylistId="";renderPlaylists();return;}
    const tracks=resolvePlaylistTracks(playlist);state.items=tracks;state.itemType="track";
    const favorites=playlist.id===FAVORITES_PLAYLIST_ID;
    const actions='<button class="primary" type="button" data-action="play-playlist"'+(tracks.length?"":" disabled")+'>▶ 播放全部</button>'+
      (favorites?"":'<button class="secondary" type="button" data-action="delete-playlist" data-playlist-id="'+esc(playlist.id)+'">刪除歌單</button>');
    root.innerHTML='<button class="back-link" type="button" data-action="back-playlists">← 返回收藏歌單</button>'+
      sectionHead(favorites?"FAVORITES":"CUSTOM PLAYLIST",playlist.name,'<span class="library-muted">'+tracks.length.toLocaleString()+' 首歌曲</span>')+
      '<div class="playlist-detail-toolbar">'+actions+'<span class="library-muted">點擊歌曲即可切換播放，佇列會使用這份歌單的完整曲目</span></div>'+
      (tracks.length?albumGroupedTrackRows(tracks,tracks,0,{groupByAlbum:false,groupTitle:"歌單曲目",groupArtist:"依歌單順序排列",removeFromPlaylist:true}):
        '<div class="library-empty"><div class="library-empty-mark">'+(favorites?"♡":"♫")+'</div><h3>這份歌單還是空的</h3><p>前往「所有歌曲」或資料夾目錄，點擊歌曲右側的「＋」，就能加入這份歌單。</p></div>');
    loadCovers();
  }
  function showCards(shows) {
    if(!shows.length)return '<div class="library-empty"><div class="library-empty-mark">▤</div><h3>還沒有 Podcast 節目</h3><p>完成 Podcast 掃描後，節目會出現在這裡。</p></div>';
    const counts=new Map();for(const e of state.episodes)counts.set(e.showId,(counts.get(e.showId)||0)+1);
    return '<div class="show-grid">'+shows.map(show=>'<button class="show-card" data-action="open-show" data-id="'+esc(show.id)+'">'+
      cover(show.coverHash,show.title,"show-cover")+'<span class="show-card-copy"><strong>'+esc(show.title)+'</strong><small>'+esc(show.author||"Podcast")+
      '</small><em>'+(counts.has(show.id)?counts.get(show.id):Math.max(0,Number(show.episodeCount)||0))+' 集單集</em></span></button>').join("")+'</div>';
  }
  function renderShows() {
    const query=normalizeSearchText(state.search);
    const shows=state.shows.filter(s=>!query||normalizeSearchText([s.title,s.author,s.description].join(" ")).includes(query));
    const showCountLabel=state.catalogKindsLoaded.shows?shows.length+" 個節目":
      "本機已載入 "+state.shows.length+" / "+Math.max(state.shows.length,Number(state.catalogCounts.shows)||0)+" 個節目";
    root.innerHTML=searchBar("搜尋節目名稱或作者")+sectionHead("PODCAST SHOWS","所有節目",'<span class="library-muted">'+showCountLabel+'</span>')+showCards(shows);
    loadCovers();
  }
  function sortPodcastEpisodesByTrackNumber(items) {
    return [...(items||[])].sort((a,b)=>{
      const trackA=Number.isSafeInteger(Number(a?.episodeNumber))&&Number(a.episodeNumber)>0?Number(a.episodeNumber):null;
      const trackB=Number.isSafeInteger(Number(b?.episodeNumber))&&Number(b.episodeNumber)>0?Number(b.episodeNumber):null;
      if(trackA!==null&&trackB!==null&&trackA!==trackB)return trackA-trackB;
      if(trackA!==null&&trackB===null)return -1;
      if(trackA===null&&trackB!==null)return 1;
      const byName=fileNameOf(a).localeCompare(fileNameOf(b),"zh-Hant",{numeric:true,sensitivity:"base"});
      return byName||String(pathOf(a)||"").localeCompare(String(pathOf(b)||""),"zh-Hant",{numeric:true,sensitivity:"base"});
    });
  }
  function renderShowDetail() {
    const show=state.shows.find(s=>s.id===state.selectedShowId);if(!show){state.view="shows";renderShows();return;}
    const episodes=sortPodcastEpisodesByTrackNumber(state.episodes.filter(e=>e.showId===show.id)).map(e=>({...e,showTitle:show.title}));
    root.innerHTML='<button class="back-link" data-action="back-shows">← 所有節目</button><div class="show-detail">'+cover(show.coverHash,show.title,"show-detail-cover")+
      '<div><span class="kicker">PODCAST SHOW</span><h3>'+esc(show.title)+'</h3><p>'+esc(show.author||"Podcast")+'</p><p class="show-description">'+esc(show.description||"尚無節目簡介。")+'</p><span class="library-muted">'+episodes.length+' 集單集</span></div></div>'+
      sectionHead("EPISODES","所有單集",'<button class="primary" data-action="play-show">從頭播放</button>')+trackRows(episodes,"episode",episodes,0,{hideCover:true});
    loadCovers();
  }
  async function renderContinue() {
    const data=await api("/api/listening?view=continue&itemType=episode&limit=100"),items=data.items||[];
    state.items=items;state.itemType="continue";
    root.innerHTML=sectionHead("CONTINUE LISTENING","繼續收聽",'<span class="library-muted">'+items.length+' 筆進度</span>')+
      (items.length?'<div class="media-list">'+items.map((p,i)=>'<article class="media-row">'+cover(p.artwork_hash,p.title)+
        '<div class="media-copy"><strong>'+esc(p.title)+'</strong><span>'+esc(p.subtitle||"Podcast")+'</span><div class="mini-progress"><i style="width:'+Math.min(100,Number(p.position_ms||0)/Math.max(1,Number(p.duration_ms||1))*100)+'%"></i></div></div>'+
        '<span class="media-duration">'+duration(p.position_ms)+' / '+duration(p.duration_ms)+'</span><button class="play-button" data-action="play" data-index="'+i+'">▶</button></article>').join("")+'</div>':
      '<div class="library-empty"><div class="library-empty-mark">◷</div><h3>暫無續播項目</h3><p>Podcast 播放進度會自動保存，之後可以從這裡接著聽。</p></div>');
    loadCovers();
  }
  async function renderReports() {
    const type=state.reportType,period=state.reportPeriod;
    const data=await api("/api/listening?view=report&itemType="+type+"&period="+period),s=data.summary||{};
    root.innerHTML='<div class="report-controls"><div><span class="kicker">LISTENING REPORT</span><h3>收聽報告</h3></div><div class="report-switch">'+
      '<button data-action="report-type" data-value="track" class="'+(type==="track"?"active":"")+'">Music</button><button data-action="report-type" data-value="episode" class="'+(type==="episode"?"active":"")+'">Podcasts</button></div></div>'+
      '<div class="period-switch">'+PERIODS.map(([k,v])=>'<button data-action="report-period" data-value="'+k+'" class="'+(period===k?"active":"")+'">'+v+'</button>').join("")+'</div>'+
      stats([["播放次數",Number(s.plays||0).toLocaleString()],["收聽時長",longDuration(s.listenedSeconds)],["收聽項目",Number(s.distinctItems||0).toLocaleString()],["完整聽完",Number(s.completed||0).toLocaleString()]])+
      sectionHead(type==="track"?"MUSIC TRACKS":"PODCAST EPISODES","各項目收聽統計",'<span class="library-muted">依總收聽時長排序</span>')+
      ((data.items||[]).length?'<div class="report-list">'+data.items.map(i=>'<div class="report-row"><div><strong>'+esc(i.title)+'</strong><small>'+esc(i.subtitle||"")+'</small></div><b>'+Number(i.plays||0)+' 次</b><span>'+longDuration(i.listened_seconds)+'</span></div>').join("")+'</div>':
      '<div class="library-empty"><div class="library-empty-mark">◷</div><h3>這個期間還沒有收聽紀錄</h3><p>播放開始後，次數與實際收聽時長會自動累計。</p></div>');
  }
  async function renderErrors() {
    const [m,p]=await Promise.all([api("/api/catalog/retries"),api("/api/catalog/podcasts/retries")]);
    state.errors=[...(m.items||[]).map(x=>({...x,itemType:"track"})),...(p.items||[]).map(x=>({...x,itemType:"episode"}))].sort((a,b)=>String(b.updatedAt||"").localeCompare(String(a.updatedAt||"")));
    root.innerHTML=sectionHead("INDEX MAINTENANCE","索引錯誤與手動修復",'<button class="secondary" data-action="refresh-errors">重新整理</button>')+
      '<p class="library-description">可直接修改檔案路徑，再單獨重新讀取該首音訊的標籤並更新索引，不必重新掃描整個資料夾。成功後會將舊路徑索引與收聽紀錄接到修正後路徑；原始音訊不會被修改。</p>'+
      (state.errors.length?'<div class="error-table-wrap"><table class="error-table"><thead><tr><th>類型</th><th>原路徑與錯誤原因</th><th>修正後路徑</th><th>操作</th></tr></thead><tbody>'+
      state.errors.map((e,i)=>'<tr><td><span class="type-pill '+(e.itemType==="episode"?"podcast":"music")+'">'+(e.itemType==="episode"?"Podcast":"Music")+'</span></td>'+
      '<td><code>'+esc(e.path)+'</code><small class="error-reason">'+esc(e.message||"索引失敗")+'</small></td>'+
      '<td><input class="path-edit" data-error-path="'+i+'" value="'+esc(e.path)+'" aria-label="修正後路徑"></td>'+
      '<td><button class="primary small" data-action="reindex-error" data-index="'+i+'">單獨重新索引</button></td></tr>').join("")+
      '</tbody></table></div>':'<div class="library-empty"><div class="library-empty-mark">✓</div><h3>目前沒有待修復錯誤</h3><p>Music 與 Podcast 的失敗重試佇列都是空的。</p></div>')+
      '<div class="statusbox" id="error-status">成功索引後，對應錯誤會從清單解除。</div>';
  }
  function render() {
    const returningFromNowPlaying=state.view!=="now-playing"&&document.querySelector(".now-playing-page");
    if(returningFromNowPlaying){
      const transport=returningFromNowPlaying.querySelector("#player-transport");
      const detailControls=returningFromNowPlaying.querySelector("#player-detail-controls");
      const dockTransport=document.querySelector(".dock-transport-host");
      const dock=document.querySelector(".dock");
      if(transport&&dockTransport){
        restoreDockTransportToDock(transport,dockTransport);
        animatePlayerControlMove(transport,"return");
      }
      if(detailControls&&dock)dock.append(detailControls);
      returningFromNowPlaying.remove();
      document.body.classList.toggle("is-podcast-view",["shows","show-detail","continue"].includes(state.view));
      document.body.classList.remove("is-now-playing");
      $("#player-now-playing")?.setAttribute("aria-label","展開正在播放頁面");
      syncActiveNavigation();
      root.classList.remove("view-enter");
      return;
    }
    if(!state.homeReady){
      message("正在讀取首頁曲庫摘要……");
      void load().then(()=>{if(state.view!=="now-playing")render();}).catch(error=>message(error?.message||"曲庫讀取失敗。","error"));
      return;
    }
    const requiredKinds=catalogKindsForView(state.view);
    const missingKinds=requiredKinds.filter(kind=>!state.catalogKindsLoaded[kind]);
    if(missingKinds.length){
      void Promise.all(missingKinds.map(kind=>ensureCatalogKind(kind,{renderOnComplete:false}))).then(()=>{
        if(state.view!=="now-playing")render();
      }).catch(error=>message(error?.message||"曲庫同步失敗。","error"));
      const waitingForFirstPage=missingKinds.some(kind=>{
        const total=Math.max(0,Number(state.catalogCounts[kind])||0);
        if(kind==="tracks"&&state.view==="tracks"&&state.tracks.length<total)return total>0;
        return (!Array.isArray(state[kind])||state[kind].length===0)&&total>0;
      });
      if(waitingForFirstPage){
        const names={tracks:"歌曲",folders:"資料夾",shows:"Podcast 節目",episodes:"Podcast 單集"};
        message("正在恢復完整曲庫"+missingKinds.map(kind=>names[kind]||kind).join("、")+"……");
        if(state.view==="tracks"){
          const notice=root.querySelector(".library-message");
          if(notice){
            notice.classList.add("catalog-loading");
            notice.textContent=catalogProgressLabel("tracks");
          }
        }
        return;
      }
    }
    switch(state.view){
      case "music":renderHome();break;
      case "tracks":renderTracks();break;
      case "recent":void renderRecentTracks().catch(e=>message(e.message,"error"));break;
      case "albums":renderAlbums();break;
      case "album-detail":renderAlbumDetail();break;
      case "playlists":if(state.selectedPlaylistId)renderPlaylistDetail();else renderPlaylists();break;
      case "folders":if(state.selectedFolder)renderFolderDetail();else renderFolders();break;
      case "shows":renderShows();break;
      case "show-detail":renderShowDetail();break;
      case "continue":void renderContinue().catch(e=>message(e.message,"error"));break;
      case "reports":void renderReports().catch(e=>message(e.message,"error"));break;
      case "errors":void renderErrors().catch(e=>message(e.message,"error"));break;
      case "now-playing":renderNowPlaying();break;
      default:renderHome();
    }
    syncActiveNavigation();
    document.body.classList.toggle("is-podcast-view",["shows","show-detail","continue"].includes(state.view));
    document.body.classList.toggle("is-now-playing",state.view==="now-playing");
    $("#player-now-playing")?.setAttribute("aria-label",state.view==="now-playing"?"收起正在播放頁面":"展開正在播放頁面");
    animateLibraryContent();
  }

  function createPlayerQueueVirtualRow() {
    const wrapper=document.createElement("div");
    wrapper.className="player-queue-virtual-row";
    wrapper.setAttribute("role","listitem");
    wrapper.style.position="absolute";
    wrapper.style.top="0";
    wrapper.style.left="0";
    wrapper.style.right="0";

    const row=document.createElement("button");
    row.type="button";
    row.className="player-queue-item";

    const number=document.createElement("span");
    number.className="player-queue-number";

    const copy=document.createElement("span");
    copy.className="player-queue-copy";
    const title=document.createElement("strong");
    title.className="player-queue-title";
    const subtitle=document.createElement("small");
    subtitle.className="player-queue-subtitle";
    copy.append(title,subtitle);

    const status=document.createElement("span");
    status.className="player-queue-status";
    row.append(number,copy,status);
    wrapper.append(row);
    return {wrapper,row,number,title,subtitle,status};
  }

  function bindPlayerQueueVirtualRow(entry,visibleIndex) {
    const virtual=queueVirtualState;
    const queueIndex=virtual.order?Number(virtual.order[visibleIndex]):visibleIndex;
    const raw=virtual.queue[queueIndex];
    if(!raw){
      entry.wrapper.hidden=true;
      entry.row.removeAttribute("data-queue-index");
      return;
    }
    const item=playable(raw,virtual.itemType);
    const current=queueIndex===state.queueIndex;
    entry.wrapper.hidden=false;
    entry.wrapper.style.height=virtual.rowHeight+"px";
    entry.wrapper.style.transform="translateY("+(visibleIndex*virtual.rowHeight)+"px)";
    entry.wrapper.dataset.visibleIndex=String(visibleIndex);
    entry.wrapper.setAttribute("aria-posinset",String(visibleIndex+1));
    entry.wrapper.setAttribute("aria-setsize",String(virtual.total));

    entry.row.dataset.queueIndex=String(queueIndex);
    entry.row.className="player-queue-item"+(current?" is-current":"");
    entry.row.setAttribute("aria-label",(visibleIndex+1)+" · "+item.title+(current?" · 正在播放":" · 待播"));
    if(current)entry.row.setAttribute("aria-current","true");
    else entry.row.removeAttribute("aria-current");
    entry.number.textContent=String(visibleIndex+1).padStart(2,"0");
    entry.title.textContent=item.title;
    entry.subtitle.textContent=item.subtitle||(item.itemType==="episode"?"Podcast 單集":"音樂曲目");
    entry.status.textContent=current?"正在播放":"待播";
  }

  function updatePlayerQueueVirtualWindow() {
    const virtual=queueVirtualState;
    const list=virtual.list;
    if(!list||!virtual.canvas||!virtual.total||!virtual.pool.length)return;

    const scrollTop=Math.max(0,Number(list.scrollTop)||0);
    const firstVisible=Math.min(virtual.total-1,Math.max(0,Math.floor(scrollTop/virtual.rowHeight)));
    const maxStart=Math.max(0,virtual.total-virtual.pool.length);
    const nextStart=Math.max(0,Math.min(firstVisible-QUEUE_OVERSCAN,maxStart));
    const delta=nextStart-virtual.start;
    if(!delta)return;

    if(Math.abs(delta)>=Math.min(4,virtual.pool.length)){
      virtual.start=nextStart;
      virtual.pool.forEach((entry,index)=>bindPlayerQueueVirtualRow(entry,nextStart+index));
      return;
    }

    if(delta>0){
      for(let step=0;step<delta;step+=1){
        const entry=virtual.pool.shift();
        virtual.pool.push(entry);
        virtual.start+=1;
        bindPlayerQueueVirtualRow(entry,virtual.start+virtual.pool.length-1);
      }
      return;
    }

    for(let step=0;step>delta;step-=1){
      const entry=virtual.pool.pop();
      virtual.pool.unshift(entry);
      virtual.start-=1;
      bindPlayerQueueVirtualRow(entry,virtual.start);
    }
  }

  function updatePlayerQueueCurrentState() {
    const virtual=queueVirtualState;
    for(const entry of virtual.pool){
      if(entry.wrapper.hidden)continue;
      const queueIndex=Number(entry.row.dataset.queueIndex);
      if(!Number.isInteger(queueIndex))continue;
      const current=queueIndex===state.queueIndex;
      entry.row.classList.toggle("is-current",current);
      if(current)entry.row.setAttribute("aria-current","true");
      else entry.row.removeAttribute("aria-current");
      entry.row.setAttribute(
        "aria-label",
        (Number(entry.wrapper.dataset.visibleIndex)+1)+" · "+entry.title.textContent+(current?" · 正在播放":" · 待播")
      );
      entry.status.textContent=current?"正在播放":"待播";
    }
  }

  function renderPlayerQueue(options={}) {
    const list=$("#player-queue-list");
    const summary=$("#player-queue-summary");
    const count=$("#player-queue-count");
    const toggle=$("#player-queue-toggle");
    if(!list)return;

    if(list.dataset.virtualScrollBound!=="true"){
      list.addEventListener("scroll",updatePlayerQueueVirtualWindow,{passive:true});
      list.dataset.virtualScrollBound="true";
    }
    if(list.dataset.virtualResizeBound!=="true"){
      window.addEventListener("resize",()=>{
        if(queueVirtualState.list===list&&queueVirtualState.total)renderPlayerQueue();
      },{passive:true});
      list.dataset.virtualResizeBound="true";
    }

    const queue=Array.isArray(state.queue)?state.queue:[];
    const queueTotal=queue.length;
    const itemType=state.currentItem?.itemType||"track";
    const searchValue=String($("#player-queue-search")?.value||"").trim();
    const searchQuery=normalizeSearchText(searchValue);
    const sourceOrder=state.shuffleEnabled&&state.shuffleOrder.length===queueTotal?state.shuffleOrder:null;
    let order=sourceOrder;
    let total=queueTotal;

    if(searchQuery){
      if(
        queueVirtualState.queue===queue&&
        queueVirtualState.filterQuery===searchQuery&&
        queueVirtualState.sourceOrder===sourceOrder&&
        Array.isArray(queueVirtualState.order)
      ){
        order=queueVirtualState.order;
      }else{
        const baseOrder=sourceOrder||queue.map((_,index)=>index);
        order=baseOrder.filter(queueIndex=>{
          const raw=queue[queueIndex];
          if(!raw)return false;
          const item=playable(raw,itemType);
          const searchable=[
            item.title,item.subtitle,item.album,item.albumArtist,item.showTitle,
            item.path,pathOf(raw),
            ...(Array.isArray(item.artists)?item.artists:[]),
            ...(Array.isArray(item.genres)?item.genres:[])
          ].filter(Boolean).join(" ");
          return normalizeSearchText(searchable).includes(searchQuery);
        });
      }
      total=order.length;
    }

    if(count)count.textContent=queueTotal.toLocaleString();
    if(toggle){
      toggle.setAttribute("aria-label",queueTotal?"播放列表，"+queueTotal.toLocaleString()+" 首":"播放列表，尚無待播項目");
      toggle.title=queueTotal?"播放列表 · "+queueTotal.toLocaleString()+" 首":"播放列表";
      toggle.classList.toggle("has-queue",queueTotal>0);
    }
    const heading=$("#player-queue-heading");
    const queueLabel=String(state.queueLabel||"播放列表");
    if(heading){heading.textContent=queueTotal?queueLabel:"播放列表";heading.title=queueTotal?queueLabel:"播放列表";}
    if(summary){
      summary.textContent=!queueTotal
        ?"尚未建立播放佇列"
        :searchQuery
          ?total.toLocaleString()+" / "+queueTotal.toLocaleString()+" 首符合搜尋 · "+(state.shuffleEnabled?"隨機播放順序":"目前播放順序")
          :queueTotal.toLocaleString()+" 首 · "+(state.shuffleEnabled?"隨機播放順序":"目前播放順序")+" · 虛擬列表"+
            (state.queueSyncPending?" · 曲庫同步中，完成後自動擴充":"");
    }

    if(!queueTotal||!total){
      const emptyMessage=!queueTotal
        ?"從歌曲、專輯、歌手、資料夾、收藏歌單或 Podcast 節目開始播放，這裡就會顯示待播項目。"
        :"沒有符合「"+searchValue+"」的項目。";
      if(!queueVirtualState.emptyNode||queueVirtualState.emptyNode.parentNode!==list){
        const empty=document.createElement("div");
        empty.className="player-queue-empty";
        list.replaceChildren(empty);
        queueVirtualState.emptyNode=empty;
      }
      queueVirtualState.emptyNode.textContent=emptyMessage;
      Object.assign(queueVirtualState,{
        list,canvas:null,pool:[],queue,order,itemType,total:0,
        rowHeight:0,poolSize:0,start:0,filterQuery:searchQuery,sourceOrder
      });
      return;
    }

    const rowHeight=window.matchMedia("(max-width:760px)").matches?QUEUE_ROW_HEIGHT_MOBILE:QUEUE_ROW_HEIGHT_DESKTOP;
    const viewportHeight=Math.max(rowHeight,list.clientHeight||400);
    const visibleCount=Math.ceil(viewportHeight/rowHeight)+1;
    const poolSize=Math.min(total,visibleCount+QUEUE_OVERSCAN*2);
    const previousScrollTop=Math.max(0,Number(list.scrollTop)||0);
    const structuralChange=
      queueVirtualState.list!==list||
      !queueVirtualState.canvas||
      !queueVirtualState.canvas.isConnected||
      queueVirtualState.queue!==queue||
      queueVirtualState.order!==order||
      queueVirtualState.filterQuery!==searchQuery||
      queueVirtualState.sourceOrder!==sourceOrder||
      queueVirtualState.itemType!==itemType||
      queueVirtualState.total!==total||
      queueVirtualState.rowHeight!==rowHeight||
      queueVirtualState.poolSize!==poolSize;

    if(structuralChange){
      const canvas=document.createElement("div");
      canvas.className="player-queue-virtual-canvas";
      canvas.style.height=(total*rowHeight)+"px";
      const fragment=document.createDocumentFragment();
      const pool=[];
      for(let index=0;index<poolSize;index+=1){
        const entry=createPlayerQueueVirtualRow();
        pool.push(entry);
        fragment.append(entry.wrapper);
      }
      canvas.append(fragment);
      list.replaceChildren(canvas);
      Object.assign(queueVirtualState,{
        list,canvas,pool,queue,order,itemType,total,rowHeight,poolSize,start:0,emptyNode:null,
        filterQuery:searchQuery,sourceOrder
      });

      const maxScrollTop=Math.max(0,list.scrollHeight-list.clientHeight);
      let targetScrollTop=options.resetScroll?0:Math.min(previousScrollTop,maxScrollTop);
      if(!options.resetScroll&&options.focusCurrent&&state.queueIndex>=0&&state.queueIndex<queue.length){
        const visibleCurrent=order?order.indexOf(state.queueIndex):state.queueIndex;
        if(visibleCurrent>=0){
          targetScrollTop=Math.min(maxScrollTop,Math.max(0,visibleCurrent*rowHeight-(viewportHeight-rowHeight)/2));
        }
      }
      // Only restore or focus the position after a structural change, never
      // during ordinary touch scrolling.
      list.scrollTop=targetScrollTop;
      const firstVisible=Math.min(total-1,Math.max(0,Math.floor((Number(list.scrollTop)||0)/rowHeight)));
      const maxStart=Math.max(0,total-poolSize);
      const start=Math.max(0,Math.min(firstVisible-QUEUE_OVERSCAN,maxStart));
      queueVirtualState.start=start;
      pool.forEach((entry,index)=>bindPlayerQueueVirtualRow(entry,start+index));
      return;
    }

    if(!options.resetScroll&&options.focusCurrent&&state.queueIndex>=0&&state.queueIndex<queue.length){
      const visibleCurrent=order?order.indexOf(state.queueIndex):state.queueIndex;
      if(visibleCurrent>=0){
        const maxScrollTop=Math.max(0,list.scrollHeight-list.clientHeight);
        const targetScrollTop=Math.min(maxScrollTop,Math.max(0,visibleCurrent*rowHeight-(viewportHeight-rowHeight)/2));
        list.scrollTop=targetScrollTop;
      }
    }
    updatePlayerQueueVirtualWindow();
    updatePlayerQueueCurrentState();
  }
  function setDock(item) {
    syncMediaSessionMetadata(item);
    renderPlayerQueue();
    $("#player-title").textContent=item?.title||"尚未選擇音訊";
    const artist=item?(item.subtitle||item.albumArtist||item.album||(item.itemType==="episode"?"Podcast":"")):"";
    $("#player-subtitle").textContent=artist||"選擇歌曲後即可播放";
    const artistSeparator=$(".now-copy-separator");
    if(artistSeparator)artistSeparator.hidden=!artist;
    $("#player-type").textContent=item?.itemType==="episode"?"PODCAST":item?"MUSIC":"READY";
    const nowTile=$("#player-now-playing");if(nowTile)nowTile.disabled=!item;
    syncFavoriteButton(item);
    if($("#lyrics-dialog")?.open)renderLyricsPanel();
    if(state.view==="now-playing")renderNowPlaying();
    const lyricsButton=$("#player-lyrics");
    if(lyricsButton)lyricsButton.disabled=!item;
    const coverNode=$("#player-cover");
    const hash=String(item?.artworkHash||"").toLowerCase();
    const requestId=++dockArtworkRequestId;
    if(hash!==dockArtworkHash){
      if(dockArtworkObjectUrl)URL.revokeObjectURL(dockArtworkObjectUrl);
      dockArtworkObjectUrl="";dockArtworkHash=hash;
    }
    coverNode.textContent=dockArtworkObjectUrl?"":(item?.title||"FA").slice(0,1).toUpperCase();
    coverNode.style.backgroundImage=dockArtworkObjectUrl?"url('"+dockArtworkObjectUrl+"')":"";
    if(/^[a-f0-9]{64}$/.test(hash)&&!dockArtworkObjectUrl){
      getArtworkBlob(hash).then(blob=>{
        if(!blob||requestId!==dockArtworkRequestId||state.currentItem?.id!==item.id)return;
        dockArtworkObjectUrl=URL.createObjectURL(blob);
        coverNode.style.backgroundImage="url('"+dockArtworkObjectUrl+"')";
        coverNode.textContent="";
      }).catch(()=>{});
    }
  }
  function syncAndroidMediaPlaybackState(force=false) {
    const bridge = window.FrameAudioAndroid;
    if (!bridge || typeof bridge.updatePlaybackState !== "function") return;
    const now = performance.now();
    if (!force && now - lastAndroidMediaPositionUpdate < 950) return;
    lastAndroidMediaPositionUpdate = now;
    try {
      bridge.updatePlaybackState(
        !state.currentItem ? "none" : audio.paused ? "paused" : "playing",
        Math.max(0, Number(audio.currentTime) || 0),
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0,
        Number(audio.playbackRate) > 0 ? Number(audio.playbackRate) : 1
      );
    } catch {}
  }

  async function nativeArtworkDataUrl(blob) {
    if (!blob || !blob.size) return "";
    if (blob.size > 4 * 1024 * 1024) return "";
    try {
      const bitmap = await createImageBitmap(blob);
      const maxSide = 512;
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas context unavailable");
      context.drawImage(bitmap, 0, 0, width, height);
      bitmap.close?.();
      return canvas.toDataURL("image/jpeg", 0.82);
    } catch {
      return await new Promise(resolve => {
        try {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
          reader.onerror = () => resolve("");
          reader.readAsDataURL(blob);
        } catch {
          resolve("");
        }
      });
    }
  }

  function publishNativeMediaMetadata(title, artist, album, blob, itemKey) {
    const bridge = window.FrameAudioAndroid;
    if (!bridge || typeof bridge.updateMediaMetadata !== "function") return;
    if (!blob) {
      try { bridge.updateMediaMetadata(title, artist, album, ""); } catch {}
      return;
    }
    void nativeArtworkDataUrl(blob).then(dataUrl => {
      if (mediaMetadataItemKey !== itemKey) return;
      try { bridge.updateMediaMetadata(title, artist, album, dataUrl); } catch {}
    });
  }

  function updateMediaPositionState(force=false) {
    const session = isAndroidNativeShell() ? null : navigator.mediaSession;
    if (!state.currentItem) {
      syncAndroidMediaPlaybackState(true);
      return;
    }
    const mediaDuration = Number(audio.duration);
    const now = performance.now();
    if (!force && now - lastMediaPositionUpdate < 900) {
      syncAndroidMediaPlaybackState(false);
      return;
    }
    if (Number.isFinite(mediaDuration) && mediaDuration > 0) {
      const currentPosition = Math.max(0, Math.min(mediaDuration, Number(audio.currentTime) || 0));
      if (session && typeof session.setPositionState === "function") {
        try {
          session.setPositionState({
            duration: mediaDuration,
            position: currentPosition,
            playbackRate: Number(audio.playbackRate) > 0 ? Number(audio.playbackRate) : 1
          });
        } catch {
          // Some iOS/Safari builds expose Media Session but not position state.
        }
      }
      lastMediaPositionUpdate = now;
    }
    syncAndroidMediaPlaybackState(force);
  }

  function syncMediaSessionPlaybackState(forcePosition=true) {
    const session = isAndroidNativeShell() ? null : navigator.mediaSession;
    if (session) {
      try {
        session.playbackState = !state.currentItem ? "none" : audio.paused ? "paused" : "playing";
      } catch {}
    }
    if (forcePosition) updateMediaPositionState(true);
    else syncAndroidMediaPlaybackState(true);
  }

  function syncMediaSessionMetadata(item) {
    const session = isAndroidNativeShell() ? null : navigator.mediaSession;
    const title = item?.title || "";
    const artist = item ? (item.subtitle || item.artist || (Array.isArray(item.artists) ? item.artists.join(" / ") : "") || item.albumArtist || item.album || (item.itemType === "episode" ? "Podcast" : "")) : "";
    const album = item ? String(item.album || item.showTitle || (item.itemType === "episode" ? artist : "") || "") : "";
    document.title = item
      ? [title, artist].filter(Boolean).join(" · ") + " | FRAME Audio"
      : defaultDocumentTitle;

    if (!item) {
      if (session) {
        try {
          session.metadata = null;
          session.playbackState = "none";
          if (typeof session.setPositionState === "function") session.setPositionState({});
        } catch {}
      }
      try { window.FrameAudioAndroid?.clearMediaSession?.(); } catch {}
      lastMediaPositionUpdate = 0;
      lastAndroidMediaPositionUpdate = 0;
      mediaSessionArtworkRequestId++;
      mediaSessionArtworkPendingKey = "";
      if (mediaSessionArtworkObjectUrl) URL.revokeObjectURL(mediaSessionArtworkObjectUrl);
      mediaSessionArtworkObjectUrl = "";
      mediaSessionArtworkObjectUrlKey = "";
      return;
    }

    const artworkHash = String(item.artworkHash || item.artwork_hash || item.artwork?.sha256 || "");
    const itemKey = [String(item.itemType || "audio"), String(item.id || item.path || title), artworkHash].join(":");
    const changed = itemKey !== mediaMetadataItemKey;
    mediaMetadataItemKey = itemKey;
    const metadata = {
      title: String(title || "未命名音訊"),
      artist: String(artist || "FRAME Audio"),
      album
    };
    const artworkUrl = artworkHash
      ? new URL("/api/artwork/" + encodeURIComponent(artworkHash), window.location.origin).href
      : "";

    if (changed) {
      try { window.FrameAudioAndroid?.updateMediaMetadata?.(metadata.title, metadata.artist, metadata.album, ""); } catch {}
    }

    if (session) {
      try {
        if (typeof MediaMetadata !== "undefined") {
          const browserMetadata = { ...metadata };
          const activeArtworkUrl = mediaSessionArtworkObjectUrl && mediaSessionArtworkObjectUrlKey === itemKey
            ? mediaSessionArtworkObjectUrl
            : (isAndroidNativeShell() ? "" : artworkUrl);
          if (artworkHash && activeArtworkUrl) {
            browserMetadata.artwork = [{ src: activeArtworkUrl }];
          }
          session.metadata = new MediaMetadata(browserMetadata);
        }
        session.playbackState = audio.paused ? "paused" : "playing";
        if (changed && typeof session.setPositionState === "function") {
          session.setPositionState({});
          lastMediaPositionUpdate = 0;
        }
      } catch {}
    }

    if (!artworkHash) {
      mediaSessionArtworkRequestId++;
      mediaSessionArtworkPendingKey = "";
      if (mediaSessionArtworkObjectUrl) URL.revokeObjectURL(mediaSessionArtworkObjectUrl);
      mediaSessionArtworkObjectUrl = "";
      mediaSessionArtworkObjectUrlKey = "";
      return;
    }

    if (mediaSessionArtworkObjectUrlKey !== itemKey && mediaSessionArtworkPendingKey !== itemKey) {
      mediaSessionArtworkPendingKey = itemKey;
      const requestId = ++mediaSessionArtworkRequestId;
      getArtworkBlob(artworkHash)
        .then(blob => {
          if (!blob || !blob.size || (blob.type && !/^image\//i.test(blob.type))) {
            throw new Error("Media Session artwork could not be loaded.");
          }
          if (requestId !== mediaSessionArtworkRequestId || mediaMetadataItemKey !== itemKey) return;
          const nextUrl = URL.createObjectURL(blob);
          const previousUrl = mediaSessionArtworkObjectUrl;
          mediaSessionArtworkObjectUrl = nextUrl;
          mediaSessionArtworkObjectUrlKey = itemKey;
          mediaSessionArtworkPendingKey = "";
          if (session && typeof MediaMetadata !== "undefined") {
            session.metadata = new MediaMetadata({
              ...metadata,
              artwork: [{ src: nextUrl, ...(blob.type ? { type: blob.type } : {}) }]
            });
          }
          publishNativeMediaMetadata(metadata.title, metadata.artist, metadata.album, blob, itemKey);
          if (previousUrl && previousUrl !== nextUrl) URL.revokeObjectURL(previousUrl);
        })
        .catch(() => {
          if (requestId === mediaSessionArtworkRequestId) mediaSessionArtworkPendingKey = "";
        });
    }
  }

  function setupMediaSessionActions() {
    const session = navigator.mediaSession;
    if (!session || typeof session.setActionHandler !== "function") return;
    if (isAndroidNativeShell()) {
      for (const action of ["play", "pause", "previoustrack", "nexttrack", "seekbackward", "seekforward", "seekto", "stop"]) {
        try { session.setActionHandler(action, null); } catch {}
      }
      return;
    }
    const handlers = {
      play: () => { if (state.currentItem && audio.src && audio.paused) audio.play().catch(() => {}); },
      pause: () => { if (!audio.paused) audio.pause(); },
      previoustrack: () => next(-1),
      nexttrack: () => next(1),
      seekbackward: details => {
        const offset = Number(details?.seekOffset) > 0 ? Number(details.seekOffset) : 10;
        audio.currentTime = Math.max(0, Number(audio.currentTime || 0) - offset);
        updateMediaPositionState(true);
      },
      seekforward: details => {
        const offset = Number(details?.seekOffset) > 0 ? Number(details.seekOffset) : 10;
        const target = Number(audio.currentTime || 0) + offset;
        audio.currentTime = Number.isFinite(audio.duration) ? Math.min(audio.duration, target) : target;
        updateMediaPositionState(true);
      },
      seekto: details => {
        const position = Number(details?.seekTime);
        if (!Number.isFinite(position) || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
        const target = Math.max(0, Math.min(audio.duration, position));
        if (details?.fastSeek && typeof audio.fastSeek === "function") audio.fastSeek(target);
        else audio.currentTime = target;
        updateMediaPositionState(true);
        timeline();
      },
      stop: () => $("#player-stop")?.click()
    };
    for (const [action, handler] of Object.entries(handlers)) {
      try { session.setActionHandler(action, handler); }
      catch {
        // Unsupported actions are omitted individually; supported actions remain active.
      }
    }
  }

  function handleAndroidBack() {
    const openDialogs = [...document.querySelectorAll('dialog[open]')];
    if (openDialogs.length) {
      const dialog = openDialogs[openDialogs.length - 1];
      try { dialog.close(); } catch { dialog.removeAttribute("open"); }
      if (dialog.id === "playlist-picker-dialog") state.playlistDialogItem = null;
      return true;
    }

    if (document.body.classList.contains("mobile-sidebar-expanded")
        || document.body.classList.contains("mobile-sidebar-closing")) {
      options.closeMobileNavigation?.();
      return true;
    }

    const queuePanel = $("#player-queue-panel");
    if (queuePanel && !queuePanel.hidden) {
      setPlayerQueueOpen(false, true);
      return true;
    }

    if (state.view === "now-playing") {
      closeNowPlaying();
      return true;
    }
    if (state.view === "album-detail") {
      state.view = "albums";
      renderAlbums();
      animateLibraryContent();
      return true;
    }
    if (state.view === "show-detail") {
      state.view = "shows";
      state.selectedShowId = "";
      renderShows();
      animateLibraryContent();
      return true;
    }
    if (state.view === "folders" && state.selectedFolder) {
      state.selectedFolder = null;
      renderFolders();
      animateLibraryContent();
      return true;
    }
    if (state.view === "playlists" && state.selectedPlaylistId) {
      state.selectedPlaylistId = "";
      renderPlaylists();
      animateLibraryContent();
      return true;
    }
    if (state.view !== "music") {
      void showView("music");
      return true;
    }
    return false;
  }

  function timeline() {
    const d=Number(audio.duration||0),p=Number(audio.currentTime||0);
    const seek=$("#player-seek");
    const seekValue=d>0?Math.max(0,Math.min(1000,Math.round(p/d*1000))):0;
    if(seek){
      seek.value=String(seekValue);
      seek.style.setProperty("--seek-progress",`${seekValue/10}%`);
    }
    $("#player-current").textContent=duration(p*1000);
    $("#player-duration").textContent=duration((d||state.currentItem?.durationMs/1000||0)*1000);
    updateMediaPositionState();
  }
  function accountTime() {
    if(!state.session)return;
    const now=performance.now(),delta=Math.max(0,Math.min(45,(now-state.tickAt)/1000));
    state.session.listenedSeconds+=delta;state.tickAt=now;
  }
  function sessionBody(completed=false) {
    const item=state.currentItem;if(!item||!state.session)return null;
    return {action:"event",sessionId:state.session.id,itemType:item.itemType,itemId:item.id,path:item.path,title:item.title,
      subtitle:item.subtitle,startedAt:state.session.startedAt,listenedSeconds:Math.floor(state.session.listenedSeconds),
      durationSeconds:Number.isFinite(audio.duration)?audio.duration:item.durationMs/1000,completed};
  }
  function persistSession(completed=false) {
    const body=sessionBody(completed);if(body)void api("/api/listening",{method:"POST",keepalive:true,body:JSON.stringify(body)}).catch(()=>{});
  }
  function saveProgress(force=false) {
    const item=state.currentItem;if(!item||!Number.isFinite(audio.currentTime))return;
    if(!force&&Date.now()-state.lastProgressSave<12000)return;state.lastProgressSave=Date.now();
    void api("/api/listening",{method:"POST",keepalive:force,body:JSON.stringify({
      action:"progress",itemType:item.itemType,itemId:item.id,path:item.path,title:item.title,subtitle:item.subtitle,
      artworkHash:item.artworkHash,positionMs:Math.round(audio.currentTime*1000),
      durationMs:Number.isFinite(audio.duration)?Math.round(audio.duration*1000):item.durationMs||null,
      playbackRate:item.itemType==="episode"?state.speed:1
    })}).catch(()=>{});
  }
  function startSession() {
    if(!state.currentItem)return;
    if(!state.session||state.session.itemId!==state.currentItem.id||state.session.itemType!==state.currentItem.itemType){
      state.session={id:crypto.randomUUID().replace(/-/g,""),itemId:state.currentItem.id,itemType:state.currentItem.itemType,startedAt:new Date().toISOString(),listenedSeconds:0};
    }
    state.tickAt=performance.now();persistSession(false);
  }
  function isPlaybackInterruption(error) {
    const messageText=String(error?.message||error||"");
    return error?.name==="AbortError" ||
      /play\(\).*interrupted|interrupted by a call to pause|interrupted by a new load request/i.test(messageText);
  }
  async function playItem(type,raw,queue=[raw],index=0,playOptions={}) {
    const selectionStartedAt=performance.now();
    audioTransitions.cancel();
    activeAudioTimingCleanup?.();
    activeAudioTimingCleanup = null;
    const requestId=++state.playRequestId;
    const isCurrentRequest=()=>requestId===state.playRequestId;
    const config=getConfig();
    const providerLabel=playbackProviderLabel(config.provider);
    activePlaybackProviderLabel=providerLabel;
    if(!config.connected||!config.storageReady||!config.baseUrl){
      appendPlaybackLog("播放中止 · "+providerLabel+" 或 Cloudflare D1 / R2 尚未就緒。","error");
      setPlaybackConnectionStatus(providerLabel+" 尚未就緒，請先完成連線測試。","error",requestId,10000);
      message(providerLabel+" 或 Cloudflare 連線尚未就緒。","error");
      $("#open-settings")?.click();
      return;
    }
    const item=playable(raw,type);
    if(!item.path||!item.id){
      appendPlaybackLog("播放中止 · 索引項目缺少檔案路徑或識別碼。","error");
      setPlaybackConnectionStatus("播放項目資料不完整。","error",requestId,10000);
      message("這筆索引缺少檔案路徑或識別碼。","error");
      return;
    }

    appendPlaybackLog("開始播放請求 · "+(item.title||"未命名音訊")+" · "+providerLabel+" · "+(type==="episode"?"Podcast":"Music"));
    appendPlaybackLog("檔案路徑："+item.path);
    setPlaybackConnectionStatus("正在連接 "+providerLabel+"…","connecting",requestId);

    const cachedEntry=state.preloadEntry?.itemId===item.id&&state.preloadEntry?.path===item.path
      ? state.preloadEntry : null;
    if(!cachedEntry)clearNextPreload();

    try {
      const infoStartedAt=performance.now();
      appendPlaybackLog(cachedEntry?.promise?"使用下一首預載的檔案資訊。":"向 "+providerLabel+" 請求檔案資訊（/api/fs/get）……");
      const requestFileInfo=()=>getOpenListFileInfo({
        baseUrl:config.baseUrl,
        path:item.path,
        timeoutMs:180000,
        onTiming:timing=>appendPlaybackLog(
          "檔案資訊 API HTTP "+timing.status+" · response "+timing.responseMs+" ms · JSON "+timing.bodyMs+" ms"+
          (timing.serverTiming?" · Server-Timing: "+timing.serverTiming:""),
          timing.status>=200&&timing.status<300?"success":"warning"
        )
      });
      const infoRequest=cachedEntry?.promise
        ? cachedEntry.promise.then(info=>{
            if(info){appendPlaybackLog("已沿用預載檔案資訊。","success");return info;}
            return requestFileInfo();
          })
        : requestFileInfo();
      const infoPromise=infoRequest.then(info=>({info,elapsedMs:Math.round(performance.now()-infoStartedAt)}));
      const progressStartedAt=performance.now();
      const progressPromise=type==="episode"
        ? api("/api/listening?view=progress&itemType="+type+"&itemId="+encodeURIComponent(item.id))
            .then(data=>({data,elapsedMs:Math.round(performance.now()-progressStartedAt)}))
            .catch(error=>{
              appendPlaybackLog("Podcast 收聽進度查詢失敗，將從頭播放 · "+(error?.message||error),"warning");
              return {data:{item:null},elapsedMs:Math.round(performance.now()-progressStartedAt)};
            })
        : Promise.resolve({data:{item:null},elapsedMs:0});
      const [infoResult,progressResult]=await Promise.all([infoPromise,progressPromise]);
      const info=infoResult.info;
      const saved=progressResult.data;
      const fileInfoElapsedMs=infoResult.elapsedMs;
      const progressLookupMs=progressResult.elapsedMs;
      console.info("[FRAME Audio] Playback preparation", {
        fileInfoMs:fileInfoElapsedMs,
        podcastProgressMs:type==="episode"?progressLookupMs:null,
        source:cachedEntry?"preload":"api",
        sizeBytes:Number(info?.size||0),
        transport:"direct-raw-url"
      });
      if(!isCurrentRequest())return;
      if(type==="episode")appendPlaybackLog("Podcast 收聽進度查詢完成 · "+progressLookupMs+" ms。");
      if(!info||info.is_dir)throw new Error(providerLabel+" 回傳的項目是資料夾，不是音訊檔案。");
      if(!info.raw_url)throw new Error(providerLabel+" /api/fs/get 沒有提供 raw_url。");
      if(!Number.isFinite(Number(info.size))||Number(info.size)<=0)throw new Error(providerLabel+" 沒有提供有效檔案大小。");
      let audioHost="未知";
      try{audioHost=new URL(String(info.raw_url),config.baseUrl||window.location.href).host;}catch{}
      appendPlaybackLog("檔案資訊取得完成 · "+fileInfoElapsedMs+" ms · "+Number(info.size).toLocaleString()+" bytes · raw_url 初始主機 "+audioHost,"success");
      setPlaybackConnectionStatus("已連接 "+providerLabel+"，正在啟動音訊…","loading",requestId);

      // Every item uses the Alist raw_url directly. The browser follows the
      // source's HTTP redirects; Pages never relays or transcodes audio.
      audio.removeAttribute("crossorigin");

      accountTime();persistSession(false);saveProgress(true);
      if(!audio.paused) {
        appendPlaybackLog("手動切歌 · 正在平滑淡出目前音訊。");
        await audioTransitions.fadeOut(45,isCurrentRequest);
        if(!isCurrentRequest())return;
        const pauseDone = new Promise(resolve => audio.addEventListener("pause", resolve, { once: true }));
        audio.pause();
        await pauseDone;
      }
      if(!isCurrentRequest())return;

      state.currentItem=item;
      syncCurrentTrackHighlight();
      syncActiveNavigation();
      if(playOptions.preserveQueue){
        state.queueIndex=index;
        if(state.shuffleOrder.length!==state.queue.length)rebuildShuffleOrder(index);
        state.shufflePosition=state.shuffleOrder.indexOf(index);
      }else{
        if(!Number.isInteger(playOptions.queueSyncToken)){
          state.queueSyncToken+=1;
          state.queueSyncPending=false;
        }
        state.queue=queue.map(x=>({...x}));
        state.queueIndex=index;
        state.queueLabel=String(playOptions.queueLabel||defaultQueueLabel(type,item)).slice(0,240);
        rebuildShuffleOrder(index);
      }
      state.session=null;
      const requestedRestoreMs=Number(playOptions.restorePositionMs);
      state.restorePositionMs=Number.isFinite(requestedRestoreMs)&&requestedRestoreMs>=0
        ?requestedRestoreMs:type==="episode"?Number(saved.item?.position_ms||0):0;
      state.restoredPlaybackPending=false;
      state.lastProgressSave=0;
      state.speed=type==="episode"?normalizePlayerSpeed(saved.item?.playback_rate):1;
      $("#player-speed").value=playerSpeedOptionValue(state.speed);
      savePlaybackQueueState();savePlaybackPosition(true,state.restorePositionMs);
      setDock(item);
      $("#player-type").textContent=(type==="episode"?"PODCAST":"MUSIC")+" · "+providerLabel.toUpperCase();

      const mediaLoadStartedAt=performance.now();
      const startupTiming = attachAudioStartupTiming(audio, mediaLoadStartedAt, {
        requestId,
        provider: config.provider || "vps",
        providerLabel,
        itemTitle: item.title,
        source: cachedEntry ? "next-preload" : "api",
        fileInfoMs: fileInfoElapsedMs,
        podcastProgressMs: type === "episode" ? progressLookupMs : null
      });
      activeAudioTimingCleanup = startupTiming;
      const warmedAudio=cachedEntry?.audio||null;
      if(cachedEntry&&state.preloadEntry===cachedEntry){
        state.preloadEntry=null;
        state.preloadAudio=null;
      }
      appendPlaybackLog("設定 HTMLAudioElement 音訊來源 · direct raw_url · host "+audioHost+"；Cloudflare Pages 不代理音訊資料。");
      audio.src=info.raw_url;
      audio.load();
      audio.playbackRate=state.speed;
      setPlaybackConnectionStatus("檔案資訊已取得，正在連接音訊串流…","loading",requestId);
      if(warmedAudio){
        const releaseWarm=()=>{
          warmedAudio.pause();
          warmedAudio.removeAttribute("src");
          try{warmedAudio.load();}catch{}
        };
        if(audio.readyState>=1)releaseWarm();
        else{
          audio.addEventListener("loadedmetadata",releaseWarm,{once:true});
          audio.addEventListener("error",releaseWarm,{once:true});
        }
      }
      try {
        appendPlaybackLog("呼叫 HTMLMediaElement.play()。");
        await audio.play();
        if(!isCurrentRequest())return;
        await audioTransitions.fadeIn(65,isCurrentRequest);
        if(!isCurrentRequest())return;
        // Some browser/WebView builds can resolve play() and begin audible playback
        // without delivering the expected "playing" event to this startup watcher.
        // A fulfilled play() promise plus current media data and an unpaused element
        // is a second, state-based confirmation; do not infer playback from canplay alone.
        if (!audio.paused && audio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          startupTiming.confirmStartedByPlayPromise();
        }
        appendPlaybackLog(
          "HTMLMediaElement.play() Promise 已完成 · paused="+audio.paused+
          " · readyState="+audio.readyState+" ("+mediaReadyStateName(audio.readyState)+")"+
          " · networkState="+audio.networkState+" ("+mediaNetworkStateName(audio.networkState)+")",
          "success"
        );
        console.info("[FRAME Audio] Playback started", {
          fileInfoMs:fileInfoElapsedMs,
          podcastProgressMs:type==="episode"?progressLookupMs:null,
          mediaStartMs:Math.round(performance.now()-mediaLoadStartedAt),
          totalMs:Math.round(performance.now()-selectionStartedAt),
          transport:"direct-raw-url-302"
        });
        $("#player-toggle").textContent="Ⅱ";
      } catch(e) {
        activeAudioTimingCleanup?.();
        activeAudioTimingCleanup = null;
        if(!isCurrentRequest())return;
        audioTransitions.restore();
        if(isPlaybackInterruption(e))return;
        $("#player-toggle").textContent="▶";
        appendPlaybackLog("播放啟動失敗 · "+(e?.name||"Error")+" · "+(e?.message||e),"error");
        setPlaybackConnectionStatus(providerLabel+" 播放啟動失敗："+(e?.message||e),"error",requestId,10000);
        message(providerLabel+" 音訊網址已載入，但瀏覽器未能開始播放。"+(e.message?" "+e.message:""),"error");
      }
    }catch(e){
      if(!isCurrentRequest())return;
      audioTransitions.restore();
      activeAudioTimingCleanup?.();
      activeAudioTimingCleanup = null;
      appendPlaybackLog("播放準備失敗 · "+(e?.name||"Error")+" · "+(e?.message||e),"error");
      setPlaybackConnectionStatus(providerLabel+" 連線失敗："+(e?.message||e),"error",requestId,12000);
      message(providerLabel+" 播放失敗（未切換其他來源）："+(e.message||e),"error");
    }
  }

  function next(delta) {
    if (!state.queue.length || state.queueIndex < 0 || !state.currentItem) return false;
    if (delta < 0 && Number(audio.currentTime || 0) > 3) {
      audio.currentTime = 0;
      updateMediaPositionState(true);
      return true;
    }
    const target = nextQueueIndex(delta);
    if (target < 0 || target >= state.queue.length) return false;
    void playItem(state.currentItem.itemType, state.queue[target], state.queue, target, { preserveQueue: true });
    return true;
  }

  // Android commands target the live player state directly. A bounded command-ID
  // cache makes native retries safe if a background WebView delays its callback.
  const handledAndroidMediaCommands = new Set();
  function handleAndroidMediaCommand(commandId, action, positionMs) {
    const id = String(commandId || "");
    const command = String(action || "");
    if (!isAndroidNativeShell() || !id) return false;
    if (handledAndroidMediaCommands.has(id)) return true;
    if (!state.currentItem) return false;

    let handled = false;
    try {
      switch (command) {
        case "next":
          next(1);
          handled = true;
          break;
        case "previous":
          next(-1);
          handled = true;
          break;
        case "play":
          if (!audio.src && state.restoredPlaybackPending && state.currentItem && state.queue[state.queueIndex]) {
            void playItem(state.currentItem.itemType, state.queue[state.queueIndex], state.queue, state.queueIndex, {
              preserveQueue: true,
              restorePositionMs: state.restorePositionMs
            });
          } else if (audio.paused && audio.src) {
            audio.play().catch(() => {});
          }
          handled = true;
          break;
        case "pause":
          if (!audio.paused) audio.pause();
          handled = true;
          break;
        case "seek": {
          const target = Math.max(0, Number(positionMs) || 0) / 1000;
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            audio.currentTime = Math.min(audio.duration, target);
          } else {
            audio.currentTime = target;
          }
          updateMediaPositionState(true);
          timeline();
          handled = true;
          break;
        }
        case "stop": {
          const stopButton = $("#player-stop");
          if (!stopButton) return false;
          stopButton.click();
          handled = true;
          break;
        }
        default:
          return false;
      }
    } catch (error) {
      console.warn("[FRAME Audio] Native media command failed", command, error);
      return false;
    }

    if (handled) {
      handledAndroidMediaCommands.add(id);
      if (handledAndroidMediaCommands.size > 64) {
        const oldest = handledAndroidMediaCommands.values().next().value;
        handledAndroidMediaCommands.delete(oldest);
      }
    }
    return handled;
  }
  window.frameAudioHandleAndroidMediaCommand = handleAndroidMediaCommand;

  setupMediaSessionActions();

  async function reindexError(i) {
    const entry=state.errors[i];if(!entry)return;
    const input=root.querySelector('[data-error-path="'+i+'"]'),newPath=String(input?.value||"").trim();
    const status=$("#error-status"),button=root.querySelector('[data-action="reindex-error"][data-index="'+i+'"]');
    if(!newPath.startsWith("/")||newPath.includes("\0")){if(status)status.textContent="路徑必須以 / 開頭，且不能包含空字元。";return;}
    if(button)button.disabled=true;if(status)status.textContent="正在單獨更新索引："+newPath;
    try{
      const cfg=getConfig();if(!cfg.connected||!cfg.storageReady)throw new Error("請先測試伺服器端 VPS Alist 與 Cloudflare 連線。");
      const result=entry.itemType==="track"?await options.reindexMusic?.(newPath):await options.reindexPodcast?.(newPath);
      if(!result?.ok)throw new Error(result?.error||"索引未成功。");
      if(newPath!==entry.path){
        const moved=await options.relink?.({itemType:entry.itemType,oldPath:entry.path,newPath});
        if(moved?.ok===false)throw new Error(moved.error||"新索引成功，但舊路徑移轉失敗。");
      }
      await options.resolveRetry?.(entry.itemType,entry.path);
      if(newPath!==entry.path)await options.resolveRetry?.(entry.itemType,newPath);
      if(status)status.textContent="PASS：已更新索引「"+(result.title||newPath)+"」，錯誤已解除。";
      await refresh({kinds:entry.itemType==="track"?["tracks","folders"]:["shows","episodes"]});await renderErrors();
    }catch(e){if(status)status.textContent="更新失敗："+(e.message||e);if(button)button.disabled=false;}
  }
  async function handleClick(event) {
    const lyricLine=event.target.closest("[data-lyric-index]");
    if(lyricLine&&(root.contains(lyricLine)||lyricLine.closest(".now-playing-page"))){
      const cue=state.lyricsCues[Number(lyricLine.dataset.lyricIndex)];
      if(cue&&Number.isFinite(cue.time)){audio.currentTime=cue.time;syncLyricsHighlight();}
      return;
    }
    const b=event.target.closest("[data-action]");if(!b)return;
    const action=b.dataset.action,i=Number(b.dataset.index);
    try{
      if(action==="navigate"){showView(b.dataset.view);return;}
      if(action==="back-now-playing"){closeNowPlaying();return;}
      if(action==="open-playlist-creator"){openPlaylistDialog();return;}
      if(action==="open-playlist-picker"){const item=state.items[i];if(item)openPlaylistDialog(item);return;}
      if(action==="close-playlist-dialog"){const dialog=$("#playlist-picker-dialog");if(dialog?.open)dialog.close();return;}
      if(action==="toggle-playlist-membership"){
        const playlist=findPlaylist(b.dataset.playlistId),item=state.playlistDialogItem;if(!playlist||!item)return;
        const added=togglePlaylistItem(playlist,item);renderPlaylistPicker();
        const status=$("#playlist-dialog-status");if(status)status.textContent=added?"已加入「"+playlist.name+"」。":"已從「"+playlist.name+"」移除。";return;
      }
      if(action==="save-playlist"){
        try{
          const playlist=createUserPlaylist($("#playlist-new-name")?.value||"");
          if(state.playlistDialogItem)togglePlaylistItem(playlist,state.playlistDialogItem,true);
          const dialog=$("#playlist-picker-dialog");if(dialog?.open)dialog.close();state.playlistDialogItem=null;
          if(state.view==="playlists"&&!state.selectedPlaylistId)renderPlaylists();
          message("已建立歌單「"+playlist.name+"」。","success");
        }catch(error){const status=$("#playlist-dialog-status");if(status)status.textContent=error.message||"建立歌單失敗。";}
        return;
      }
      if(action==="open-playlist"){
        const playlist=findPlaylist(b.dataset.playlistId);if(!playlist)return;
        state.selectedPlaylistId=playlist.id;render();
        await ensureCatalogKind("tracks");
        if(state.view==="playlists"&&state.selectedPlaylistId===playlist.id){renderPlaylistDetail();animateLibraryContent();}
        return;
      }
      if(action==="back-playlists"){state.selectedPlaylistId="";renderPlaylists();animateLibraryContent();return;}
      if(action==="delete-playlist"){
        const playlist=findPlaylist(b.dataset.playlistId);if(!playlist||playlist.id===FAVORITES_PLAYLIST_ID)return;
        if(!window.confirm("確定刪除「"+playlist.name+"」？只會刪除這份歌單，不會刪除原始音訊。"))return;
        state.playlists=state.playlists.filter(entry=>entry.id!==playlist.id);state.selectedPlaylistId="";
        saveUserPlaylists();renderPlaylists();animateLibraryContent();return;
      }
      if(action==="remove-from-playlist"){
        const playlist=findPlaylist(state.selectedPlaylistId),item=state.items[i];if(!playlist||!item)return;
        togglePlaylistItem(playlist,item,false);renderPlaylistDetail();return;
      }
      if(action==="back-folders"){state.selectedFolder=null;renderFolders();animateLibraryContent();return;}
      if(action==="open-folder"){
        const folder=state.items[i];if(!folder)return;
        state.selectedFolder=folder;render();
        await ensureCatalogKind("tracks");
        if(state.view==="folders"&&state.selectedFolder?.id===folder.id){renderFolderDetail();animateLibraryContent();}
        return;
      }
      if(action==="play-folder"){
        const expectedView=state.view;
        if(!await ensureCompleteTrackCatalogForPlayback(expectedView))return;
        const folder=state.selectedFolder,list=folderTracks(folder);
        if(list.length)await playItem("track",list[0],list,0,{queueLabel:"資料夾 / "+displayFolderName(folder?.name||folder?.path?.split("/").filter(Boolean).pop()||"未命名資料夾")});
        return;
      }
      if(action==="play-playlist"){
        const expectedView=state.view;
        if(!await ensureCompleteTrackCatalogForPlayback(expectedView))return;
        const playlist=findPlaylist(state.selectedPlaylistId),list=resolvePlaylistTracks(playlist);
        if(list.length)await playItem("track",list[0],list,0,{queueLabel:playlist?.id===FAVORITES_PLAYLIST_ID?"我喜歡的音樂":"歌單 / "+String(playlist?.name||"播放列表")});
        return;
      }
      if(action==="reindex-current-lyrics"){
        const item=state.currentItem,button=b,status=$("#now-playing-reindex-status");
        if(!item||item.itemType!=="track"||typeof options.reindexMusic!=="function")return;
        button.disabled=true;if(status)status.textContent="正在單獨重新讀取這首 FLAC 的原生 Vorbis 歌詞標籤……";
        try{
          const result=await options.reindexMusic(pathOf(item));
          if(!result?.ok)throw new Error(result?.error||"單首重新索引失敗。");
          await refresh();
          const updated=state.tracks.find(track=>track.id===item.id||pathOf(track)===pathOf(item));
          if(updated)state.currentItem=playable(updated,"track");
          setDock(state.currentItem);
          if(state.view==="now-playing")renderNowPlaying();
          const latest=$("#now-playing-reindex-status");
          if(latest)latest.textContent="PASS：已更新本首歌的歌詞與標籤，原始音訊未修改。";
        }catch(error){if(status)status.textContent="重新索引失敗："+(error.message||error);button.disabled=false;}
        return;
      }
      if(action==="open-show"){
        state.selectedShowId=b.dataset.id;
        state.view="show-detail";
        render();
        await Promise.all(["shows","episodes"].map(kind=>ensureCatalogKind(kind)));
        if(state.view==="show-detail"){renderShowDetail();animateLibraryContent();}
        return;
      }
      if(action==="open-album"){state.selectedAlbum=state.items[i]||null;state.view="album-detail";renderAlbumDetail();animateLibraryContent();return;}
      if(action==="open-track-album"){openAlbumFromTrack(state.items[i]);return;}
      if(action==="back-albums"){state.view="albums";renderAlbums();animateLibraryContent();return;}
      if(action==="back-shows"){state.view="shows";state.selectedShowId="";renderShows();animateLibraryContent();return;}
      if(action==="tracks-page"){
        const nextPage=Number(b.dataset.page);
        if(!Number.isInteger(nextPage))return;
        state.trackPage=Math.max(0,nextPage);
        renderTracks();
        animateLibraryContent();
        root.scrollIntoView({block:"start",behavior:"smooth"});
        return;
      }
      if(action==="play"){
        const type=state.itemType;
        let queue=state.items;
        let selectedIndex=i;
        let item=queue[selectedIndex];
        if(!item)return;
        if(type==="continue"){
          const p=item;
          await playItem("episode",{id:p.item_id,title:p.title,showTitle:p.subtitle,path:p.path,artworkHash:p.artwork_hash,durationMs:p.duration_ms},[item],0,{
            queueLabel:"繼續收聽 / "+String(p.subtitle||"Podcast")
          });
        }else{
          const queueLabel=defaultQueueLabel(type,item);
          if(type==="track"&&state.view==="tracks"&&!state.catalogKindsLoaded.tracks){
            // Start the selected song immediately. Fill the remaining queue in
            // the background after all catalogue pages have been restored.
            const catalogPromise=ensureCatalogKind("tracks");
            const query=state.search;
            const syncToken=++state.queueSyncToken;
            state.queueSyncPending=true;
            renderPlayerQueue();
            await playItem(type,item,queue,selectedIndex,{queueLabel,queueSyncToken:syncToken});
            syncAllTracksQueueAfterLoad(catalogPromise,query,queueLabel,syncToken);
          }else{
            if(type==="track"&&catalogKindsForView(state.view).includes("tracks")&&!state.catalogKindsLoaded.tracks){
              const expectedView=state.view;
              if(!await ensureCompleteTrackCatalogForPlayback(expectedView))return;
              queue=state.items;
              selectedIndex=findPlaybackItemIndex(queue,String(item.id||item.item_id||""),String(pathOf(item)||""));
              if(selectedIndex<0)throw new Error("完整曲庫載入完成，但找不到剛選取的歌曲。請重新點選。");
              item=queue[selectedIndex];
            }
            await playItem(type,item,queue,selectedIndex,{queueLabel});
          }
        }
        return;
      }
      if(action==="play-album"){
        const expectedView=state.view;
        if(!await ensureCompleteTrackCatalogForPlayback(expectedView))return;
        const album=state.selectedAlbum;
        const list=orderedAlbumTracks(album?.tracks||[]);
        const queueLabel=album?"專輯 / "+String(album.title||"未命名專輯")+(album.artist?"（"+album.artist+"）":""):"專輯";
        if(list.length)await playItem("track",list[0],list,0,{queueLabel});return;
      }
      if(action==="refresh-album-metadata"){await refreshAlbumMetadata();return;}
      if(action==="play-show"){
        const show=state.shows.find(s=>s.id===state.selectedShowId),list=sortPodcastEpisodesByTrackNumber(state.episodes.filter(e=>e.showId===show?.id)).map(e=>({...e,showTitle:show.title}));
        if(list.length)await playItem("episode",list[0],list,0,{queueLabel:"Podcast / "+String(show?.title||"節目")});return;
      }
      if(action==="play-group"){
        const group=state.items[i];if(!group)return;
        const groupType=state.itemType;
        const expectedView=state.view;
        if(!await ensureCompleteTrackCatalogForPlayback(expectedView))return;
        let list=[],queueLabel="音樂";
        if(groupType==="artist"){
          const artist=String(group[0]||"未知藝人");
          list=state.tracks.filter(track=>(track.artists?.length?track.artists:[track.albumArtist||"未知藝人"]).includes(artist));
          queueLabel="歌手 / "+artist;
        }else if(groupType==="folder"){
          const folderPath=String(group.path||"");
          const prefix=folderPath.endsWith("/")?folderPath:folderPath+"/";
          list=state.tracks.filter(track=>{
            const path=String(pathOf(track)||"");
            return path===folderPath||path.startsWith(prefix);
          });
          queueLabel="資料夾 / "+displayFolderName(group.name||folderPath.split("/").filter(Boolean).pop()||"未命名資料夾");
        }
        if(list.length)await playItem("track",list[0],list,0,{queueLabel});return;
      }
      if(action==="report-type"){state.reportType=b.dataset.value;await renderReports();return;}
      if(action==="report-period"){state.reportPeriod=b.dataset.value;await renderReports();return;}
      if(action==="refresh-errors"){await renderErrors();return;}
      if(action==="reindex-error"){await reindexError(i);return;}
    }catch(e){message(e.message||"操作失敗。","error");}
  }
  root.addEventListener("click",event=>{
    const button=event.target?.closest?.('button[data-action="download-track"]');
    if(!button)return;
    event.preventDefault();
    event.stopPropagation();
    const index=Number(button.dataset.index);
    const item=state.items[index];
    if(!item||button.disabled)return;
    button.disabled=true;
    void downloadTrack(item)
      .catch(error=>appendPlaybackLog("歌曲下載失敗 · "+String(error?.message||error),"error"))
      .finally(()=>{
        if(button.isConnected){button.disabled=false;button.blur();}
      });
  },true);
  root.addEventListener("click",handleClick);
  $("#playlist-picker-dialog")?.addEventListener("click",handleClick);
  $("#playlist-new-name")?.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();$("#playlist-create-submit")?.click();}});
  function refreshSearchResults(input) {
    if(!input)return;
    const nextSearch=input.value;
    if(state.view==="tracks")state.trackPage=0;
    state.search=nextSearch;
    const start=input.selectionStart,end=input.selectionEnd;
    render();
    const replacement=$("#library-search");
    if(replacement){
      replacement.focus({preventScroll:true});
      if(Number.isInteger(start)&&Number.isInteger(end)){
        try{replacement.setSelectionRange(start,end);}catch{}
      }
    }
  }
  root.addEventListener("compositionstart",event=>{
    if(event.target.id==="library-search")state.searchComposing=true;
  });
  root.addEventListener("compositionend",event=>{
    if(event.target.id!=="library-search")return;
    state.searchComposing=false;
    refreshSearchResults(event.target);
  });
  root.addEventListener("input",event=>{
    if(event.target.id!=="library-search")return;
    state.search=event.target.value;
    if(state.searchComposing||event.isComposing)return;
    refreshSearchResults(event.target);
  });
  $("#playback-log-copy")?.addEventListener("click",async()=>{
    if(!playbackLogEntries.length)return;
    try{
      await navigator.clipboard.writeText(playbackLogEntries.join("\n"));
      const button=$("#playback-log-copy");
      if(button){const label=button.textContent;button.textContent="已複製";window.setTimeout(()=>{button.textContent=label;},1200);}
    }catch(error){appendPlaybackLog("複製日誌失敗 · "+(error?.message||error),"warning");}
  });
  $("#playback-log-clear")?.addEventListener("click",()=>{
    playbackLogEntries.length=0;
    const output=$("#playback-log-output");
    if(output)output.innerHTML='<div class="playback-log-placeholder">尚無日誌。選擇歌曲或 Podcast 單集後，這裡會記錄連線與播放事件。</div>';
    const count=$("#playback-log-count");
    if(count)count.textContent="0 筆";
  });
  audio.addEventListener("error",()=>{
    if(!state.currentItem||!audio.src)return;
    const code=audio.error?audio.error.code:"未知";
    $("#player-toggle").textContent="▶";
    $("#player-type").textContent=activePlaybackProviderLabel.toUpperCase()+" ERROR";
    $("#player-subtitle").textContent=activePlaybackProviderLabel+" 音訊載入失敗，MediaError code："+code+"。未自動切換其他來源。";
    if(!activeAudioTimingCleanup){
      appendPlaybackLog("HTML5 Audio 發生錯誤 · MediaError code="+code+" · "+(audio.error?.message||"無更多錯誤資訊"),"error");
      setPlaybackConnectionStatus(activePlaybackProviderLabel+" 音訊載入失敗 · MediaError "+code,"error",state.playRequestId,10000);
    }
    syncMediaSessionPlaybackState();
    console.error("[FRAME Audio] "+activePlaybackProviderLabel+" HTML5 Audio MediaError code:",code);
  });
  audio.addEventListener("play",()=>{
    startSession();saveProgress(true);savePlaybackPosition(true);
    if(state.currentItem?.itemType==="track"){
      const playedTrack={...state.currentItem,recentlyPlayedAt:new Date().toISOString()};
      const id=String(playedTrack.id||playedTrack.item_id||""),path=pathOf(playedTrack);
      const isSameTrack=item=>
        (id&&String(item.id||item.item_id||"")===id)||(path&&pathOf(item)===path);
      state.recentTracks=[playedTrack,...state.recentTracks.filter(item=>!isSameTrack(item))].slice(0,8);
      state.recentTrackRows=[playedTrack,...state.recentTrackRows.filter(item=>!isSameTrack(item))].slice(0,50);
      state.recentTrackRowsLoadedAt=Date.now();
    }
    $("#player-toggle").textContent="Ⅱ";
    document.body.classList.add("is-audio-playing");
    // Re-publish after the media element starts and the browser can activate
    // this tab's media session (important for iOS Lock Screen artwork).
    syncMediaSessionMetadata(state.currentItem);
    syncMediaSessionPlaybackState();
  });
  audio.addEventListener("playing",()=>{
    // Re-publish once playback is active for Bluetooth/AVRCP metadata.
    syncMediaSessionMetadata(state.currentItem);
    syncMediaSessionPlaybackState();
  });
  audio.addEventListener("pause",()=>{
    accountTime();persistSession(false);saveProgress(true);savePlaybackPosition(true);savePlaybackQueueState();$("#player-toggle").textContent="▶";
    document.body.classList.remove("is-audio-playing");
    syncMediaSessionPlaybackState();
  });
  audio.addEventListener("loadedmetadata",()=>{
    if(state.restorePositionMs>3000&&Number.isFinite(audio.duration)&&state.restorePositionMs<audio.duration*1000-5000)audio.currentTime=state.restorePositionMs/1000;
    state.restorePositionMs=0;timeline();updateMediaPositionState(true);maybePreloadNextItem();
  });
  audio.addEventListener("durationchange",()=>updateMediaPositionState(true));
  audio.addEventListener("seeked",()=>{updateMediaPositionState(true);savePlaybackPosition(true);});
  audio.addEventListener("ratechange",()=>{updateMediaPositionState(true);savePlaybackQueueState();});
  audio.addEventListener("timeupdate",()=>{timeline();syncLyricsHighlight();maybePreloadNextItem();savePlaybackPosition(false);syncAndroidMediaPlaybackState();});
  audio.addEventListener("ended",()=>{
    accountTime();persistSession(true);saveProgress(true);state.session=null;
    if(state.playMode==="repeat-one"){
      audio.currentTime=0;
      audio.play().catch(error=>message(error.message||"單曲循環播放失敗。","error"));
      return;
    }
    const targetIndex=nextQueueIndex(1);
    if(targetIndex>=0&&targetIndex<state.queue.length){
      console.info("[FRAME Audio] Queue ended; advancing to next track",{
        queueIndex:state.queueIndex,nextQueueIndex:targetIndex,queueLength:state.queue.length,
        playMode:state.playMode,shuffleEnabled:state.shuffleEnabled
      });
      void playItem(state.currentItem.itemType,state.queue[targetIndex],state.queue,targetIndex,{preserveQueue:true});
    }else{
      clearNextPreload();
      $("#player-toggle").textContent="▶";
      document.body.classList.remove("is-audio-playing");
      syncMediaSessionPlaybackState();
      console.info("[FRAME Audio] Queue finished",{
        queueIndex:state.queueIndex,queueLength:state.queue.length,
        playMode:state.playMode,shuffleEnabled:state.shuffleEnabled
      });
    }
  });
  $("#player-toggle")?.addEventListener("click",()=>{
    if(!audio.src){
      if(state.restoredPlaybackPending&&state.currentItem&&state.queue[state.queueIndex]){
        void playItem(state.currentItem.itemType,state.queue[state.queueIndex],state.queue,state.queueIndex,{
          preserveQueue:true,restorePositionMs:state.restorePositionMs
        });
        return;
      }
      message("請先從曲庫選擇歌曲或 Podcast 單集。");return;
    }
    if(audio.paused){
      const requestId=++state.playRequestId;
      audio.play().then(()=>{
        if(requestId===state.playRequestId)$("#player-toggle").textContent="Ⅱ";
      }).catch(error=>{
        if(requestId!==state.playRequestId||isPlaybackInterruption(error))return;
        $("#player-toggle").textContent="▶";
        message(error.message||"瀏覽器無法開始播放。","error");
      });
    }else{
      state.playRequestId+=1;
      audio.pause();
    }
  });
  $("#player-prev")?.addEventListener("click",()=>next(-1));
  $("#player-next")?.addEventListener("click",()=>next(1));
  $("#player-stop")?.addEventListener("click",()=>{
    state.playRequestId+=1;
    state.queueSyncToken+=1;
    state.queueSyncPending=false;
    appendPlaybackLog("使用者停止播放。");
    setPlaybackConnectionStatus("已停止播放。","idle",state.playRequestId,1400);
    clearNextPreload();
    audioTransitions.restore();
    accountTime();persistSession(false);saveProgress(true);audio.pause();audio.removeAttribute("src");audio.removeAttribute("crossorigin");audio.load();
    state.currentItem=null;syncCurrentTrackHighlight();state.session=null;state.queue=[];state.queueIndex=-1;state.shuffleOrder=[];state.shufflePosition=-1;state.restorePositionMs=0;clearSavedPlaybackState();setDock(null);timeline();
  });
  $("#player-seek")?.addEventListener("input",e=>{
    const value=Math.max(0,Math.min(1000,Number(e.target.value)||0));
    e.target.style.setProperty("--seek-progress",`${value/10}%`);
  });
  $("#player-seek")?.addEventListener("change",e=>{if(Number.isFinite(audio.duration)&&audio.duration>0)audio.currentTime=audio.duration*Number(e.target.value)/1000;});
  $("#player-speed")?.addEventListener("change",e=>{
    state.speed=normalizePlayerSpeed(e.target.value);
    e.target.value=playerSpeedOptionValue(state.speed);
    audio.playbackRate=state.speed;
    if(state.currentItem?.itemType==="episode")saveProgress(true);
    savePlaybackQueueState();
  });

  $("#player-shuffle")?.addEventListener("click",()=>{
    state.shuffleEnabled=!state.shuffleEnabled;
    clearNextPreload();
    rebuildShuffleOrder(state.queueIndex);
    updateShuffleButton();
    renderPlayerQueue();
    savePlayerPreferences();
    savePlaybackQueueState();
  });
  $("#player-mode")?.addEventListener("click",()=>{
    const index=PLAY_MODES.indexOf(state.playMode);
    state.playMode=PLAY_MODES[(index+1)%PLAY_MODES.length];
    clearNextPreload();
    updatePlayerModeButton();savePlayerPreferences();savePlaybackQueueState();
  });
  $("#lyrics-close")?.addEventListener("click",()=>$("#lyrics-dialog")?.close());
  $("#player-lyrics")?.addEventListener("click",()=>{
    if(!state.currentItem){message("請先播放一首歌曲。");return;}
    renderLyricsPanel();openModal($("#lyrics-dialog"));syncLyricsHighlight();
  });
  $("#player-favorite-toggle")?.addEventListener("click",()=>{
    const item=state.currentItem;if(!item||item.itemType!=="track")return;
    const favorites=findPlaylist(FAVORITES_PLAYLIST_ID);if(!favorites)return;
    togglePlaylistItem(favorites,item);
    syncFavoriteButton(item);
    if(state.view==="playlists"&&state.selectedPlaylistId===FAVORITES_PLAYLIST_ID)renderPlaylistDetail();
  });
  $("#player-now-playing")?.addEventListener("click",()=>{
    if(!state.currentItem){message("請先從曲庫選擇音訊。");return;}
    options.closeMobileNavigation?.();
    if(state.view==="now-playing")closeNowPlaying();
    else void showView("now-playing");
  });
  let queuePanelCloseTimer = 0;
  let queuePanelTransitionId = 0;
  function setPlayerQueueOpen(open, restoreFocus = false) {
    const panel = $("#player-queue-panel");
    const button = $("#player-queue-toggle");
    if (!panel || !button) return;
    const transitionId = ++queuePanelTransitionId;
    if (queuePanelCloseTimer) {
      clearTimeout(queuePanelCloseTimer);
      queuePanelCloseTimer = 0;
    }
    if (open) {
      panel.classList.remove("queue-closing", "queue-opening");
      panel.hidden = false;
      void panel.offsetWidth;
      panel.classList.add("queue-opening");
      button.setAttribute("aria-expanded", "true");
      renderPlayerQueue({focusCurrent:true});
      panel.addEventListener("animationend", event => {
        if (transitionId === queuePanelTransitionId && event.target === panel && event.animationName === "player-queue-enter") {
          panel.classList.remove("queue-opening");
        }
      }, { once: true });
      return;
    }
    if (panel.hidden) {
      button.setAttribute("aria-expanded", "false");
      return;
    }
    panel.classList.remove("queue-opening");
    panel.classList.add("queue-closing");
    button.setAttribute("aria-expanded", "false");
    const finish = () => {
      if (transitionId !== queuePanelTransitionId) return;
      panel.hidden = true;
      panel.classList.remove("queue-closing");
      queuePanelCloseTimer = 0;
      if (restoreFocus) button.focus({ preventScroll: true });
    };
    panel.addEventListener("animationend", event => {
      if (event.target === panel && event.animationName === "player-queue-exit") finish();
    }, { once: true });
    queuePanelCloseTimer = setTimeout(finish, 360);
  }
  $("#player-queue-toggle")?.addEventListener("click",()=>{
    const panel=$("#player-queue-panel");
    if(!panel)return;
    const isOpen=!panel.hidden&&!panel.classList.contains("queue-closing");
    setPlayerQueueOpen(!isOpen);
  });
  const playerQueueSearch=$("#player-queue-search");
  let playerQueueSearchComposing=false;
  playerQueueSearch?.addEventListener("compositionstart",()=>{playerQueueSearchComposing=true;});
  playerQueueSearch?.addEventListener("compositionend",()=>{
    playerQueueSearchComposing=false;
    renderPlayerQueue({resetScroll:true});
  });
  playerQueueSearch?.addEventListener("input",event=>{
    if(playerQueueSearchComposing||event.isComposing)return;
    renderPlayerQueue({resetScroll:true});
  });
  $("#player-queue-close")?.addEventListener("click",()=>{
    setPlayerQueueOpen(false,true);
  });
  $("#player-queue-list")?.addEventListener("click",event=>{
    const row=event.target.closest("[data-queue-index]");
    if(!row)return;
    const targetIndex=Number(row.dataset.queueIndex);
    if(!Number.isInteger(targetIndex)||targetIndex<0||targetIndex>=state.queue.length)return;
    const type=state.currentItem?.itemType||"track";
    if(targetIndex===state.queueIndex){
      if(state.restoredPlaybackPending)void playItem(type,state.queue[targetIndex],state.queue,targetIndex,{preserveQueue:true,restorePositionMs:state.restorePositionMs});
      return;
    }
    void playItem(type,state.queue[targetIndex],state.queue,targetIndex,{preserveQueue:true});
  });
  document.addEventListener("keydown",event=>{
    if(event.key!=="Escape")return;
    const panel=$("#player-queue-panel");
    if(panel&&!panel.hidden){
      setPlayerQueueOpen(false,true);
    }
  });

  $("#lyrics-list")?.addEventListener("click",event=>{
    const line=event.target.closest("[data-lyric-index]");if(!line)return;
    const cue=state.lyricsCues[Number(line.dataset.lyricIndex)];
    if(cue&&Number.isFinite(cue.time)){audio.currentTime=cue.time;syncLyricsHighlight({forceScroll:true});}
  });

  window.setInterval(()=>{if(!state.currentItem||audio.paused)return;accountTime();persistSession(false);saveProgress(false);savePlaybackPosition(true);timeline();},15000);
  window.addEventListener("pagehide",()=>{accountTime();persistSession(false);saveProgress(true);savePlaybackPosition(true);savePlaybackQueueState();});
  async function showView(name){
    const target=name==="podcasts"?"shows":name;
    if(target==="now-playing"&&!state.currentItem){message("請先從曲庫選擇音訊。");return;}
    const returningFromNowPlaying=state.view==="now-playing"&&target!=="now-playing";
    const restoringLibraryDetail=state.view==="now-playing"&&target===state.lastLibraryView;
    if(target!=="now-playing")state.lastLibraryView=target;
    if(target==="folders"&&!restoringLibraryDetail)state.selectedFolder=null;
    if(target==="playlists"&&!restoringLibraryDetail)state.selectedPlaylistId="";
    state.view=target;
    if(target!=="now-playing"&&!returningFromNowPlaying)state.search="";
    if(returningFromNowPlaying){render();return;}
    if(!state.homeReady){
      try{await load();}
      catch(error){
        if(state.view===target)message(error?.message||"曲庫載入失敗，已保留本機快取。","error");
        return;
      }
    }
    // Never wait for a network summary refresh or a full category sync on
    // ordinary navigation. render() paints memory/cache immediately and
    // starts any missing category restore in the background.
    if(state.view===target)render();
  }
  async function refresh(options={}) {
    const previousRevisions={...state.catalogRevisions};
    const previousCounts={...state.catalogCounts};
    const previouslyLoaded={...state.catalogKindsLoaded};
    try {
      await load();
      const allKinds=["tracks","folders","shows","episodes"];
      const changedKinds=new Set(allKinds.filter(kind =>
        String(previousRevisions[kind]||"")!==String(state.catalogRevisions[kind]||"") ||
        Number(previousCounts[kind]||0)!==Number(state.catalogCounts[kind]||0)
      ));
      for(const kind of changedKinds)state.catalogKindsLoaded[kind]=false;
      state.loaded=allCatalogKindsLoaded();

      const requestedKinds=new Set(catalogKindsForView(state.view));
      if(state.currentItem?.itemType==="track")requestedKinds.add("tracks");
      for(const kind of changedKinds){
        if(previouslyLoaded[kind])requestedKinds.add(kind);
      }
      if(Array.isArray(options.kinds)){
        for(const kind of options.kinds){
          if(!allKinds.includes(kind))continue;
          if(options.force===true||changedKinds.has(kind)||previouslyLoaded[kind])requestedKinds.add(kind);
        }
      }
      const syncKinds=[...requestedKinds].filter(kind =>
        options.force===true||changedKinds.has(kind)||!state.catalogKindsLoaded[kind]
      );
      await Promise.all(syncKinds.map(kind => ensureCatalogKind(kind,{
        force:options.force===true||changedKinds.has(kind)
      })));
      if(changedKinds.size){
        console.info("[FRAME Audio] Catalogue revisions changed",{
          changedKinds:[...changedKinds],syncedKinds:syncKinds
        });
      }
      return {ok:true,changedKinds:[...changedKinds],syncedKinds:syncKinds};
    } catch(error) {
      console.warn("[FRAME Audio] Catalogue refresh failed.",error);
      if(!options.silent)message(error?.message||"曲庫更新失敗，已保留本機快取。","error");
      return {ok:false,error};
    }
  }
  let foregroundCatalogRefreshPromise=null;
  let lastForegroundCatalogRefreshAt=0;
  async function refreshCatalogOnForeground() {
    if(document.visibilityState!=="visible")return;
    if(foregroundCatalogRefreshPromise)return foregroundCatalogRefreshPromise;
    const now=Date.now();
    if(now-lastForegroundCatalogRefreshAt<15000)return;
    lastForegroundCatalogRefreshAt=now;
    foregroundCatalogRefreshPromise=refresh({silent:true,source:"foreground"})
      .finally(()=>{foregroundCatalogRefreshPromise=null;});
    return foregroundCatalogRefreshPromise;
  }
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState==="visible")void refreshCatalogOnForeground();
  });
  loadUserPlaylists();
  loadPlayerPreferences();updatePlayerModeButton();updateShuffleButton();
  setDock(null);void showView("music").finally(scheduleTrackCatalogWarmup);
  return {showView,refresh,load,handleAndroidBack};
}
