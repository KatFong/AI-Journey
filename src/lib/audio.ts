import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

/**
 * 單一播放器：同一時間只播一段錄音。
 * 卡片列表可能有幾十個錄音，唔可以每張卡各自 hold 住一個 player。
 */
let player: AudioPlayer | null = null;
let playingUri: string | null = null;

export async function togglePlay(uri: string): Promise<void> {
  if (playingUri === uri && player) {
    player.pause();
    player.remove();
    player = null;
    playingUri = null;
    return;
  }

  player?.remove();
  await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
  player = createAudioPlayer({ uri });
  playingUri = uri;
  player.play();
}

export function stopPlayback() {
  player?.remove();
  player = null;
  playingUri = null;
}
