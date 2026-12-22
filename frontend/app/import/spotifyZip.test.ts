import { describe, expect, it } from "vitest";
import { extractSpotifyHistory, SpotifyZipError } from "./spotifyZip";
import { makeZip } from "./zipFixture";

const DIR = "Spotify Extended Streaming History/";

describe("extractSpotifyHistory", () => {
  it("extrait seulement les fichiers d'écoute audio, triés, compressés ou non", async () => {
    const zip = makeZip([
      { name: `${DIR}Streaming_History_Audio_2023_1.json`, text: '[{"b":2}]' },
      { name: `${DIR}Streaming_History_Video_2023.json`, text: "[]" },
      { name: `${DIR}ReadMeFirst_ExtendedStreamingHistory.pdf`, text: "%PDF" },
      { name: `${DIR}Streaming_History_Audio_2019-2022_0.json`, text: '[{"a":1}]', method: 0 },
    ]);
    const files = await extractSpotifyHistory(zip);
    expect(files.map((file) => file.name)).toEqual(["Streaming_History_Audio_2019-2022_0.json", "Streaming_History_Audio_2023_1.json"]);
    expect(await files[0].text()).toBe('[{"a":1}]');
    expect(await files[1].text()).toBe('[{"b":2}]');
  });

  it("signale une archive sans historique audio", async () => {
    const zip = makeZip([{ name: "Spotify Account Data/StreamingHistory_music_0.json", text: "[]" }]);
    await expect(extractSpotifyHistory(zip)).rejects.toMatchObject({ kind: "empty" });
  });

  it("refuse un fichier qui n'est pas un ZIP", async () => {
    await expect(extractSpotifyHistory(new Blob(["pas un zip du tout, vraiment pas"]))).rejects.toBeInstanceOf(SpotifyZipError);
  });

  it("refuse une archive chiffrée", async () => {
    const zip = makeZip([{ name: "Streaming_History_Audio_2023.json", text: "[]", flags: 1 }]);
    await expect(extractSpotifyHistory(zip)).rejects.toMatchObject({ kind: "unsupported" });
  });
});
