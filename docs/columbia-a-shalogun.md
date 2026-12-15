# Columbia a Shalogún

Choose **Rumba → Columbia → Columbia A Shalogun** to play the
[percussion score](../data/rhythms/Rumba/Columbia/columbia_a_shalogun.yaml).
The 28 sections follow the [stereo recording](https://www.youtube.com/watch?v=x154jJxbfWE).
Times in the section names and measure comments refer to that recording.
Playback starts on the first strike, about half a second into the source.

## Listening guide

| Section | Source time | What to listen for |
|---|---|---|
| 01 | 0:00 | Seven short strikes on 1, 5, 9, 11, 15, 19 and 23 |
| 02 | About 0:03 | A faint ringing layer joins the wood, followed by the drum entries |
| 13–19 | 3:30–4:23 | The pulse accelerates from 124 to 181 BPM |
| 23 | 5:26 | The guataca accents come forward slightly |
| 28 | 6:39 | Repeated low strokes and a final ensemble accent around 6:46.8 |

Use the mixer to solo the catá and compare its seven single strokes with
[Taíta Columbín](taita-columbin.md). In Shalogún the opening figure is
`||T---L-|--T-L-|--T---|L---T-||`. The suggested sticking puts the two adjacent
strokes on 9 and 11 on opposite hands. The only diamond in this part is the
final accent. Solo the guataca to hear the short and ringing attacks, then
toggle mute to hear how much they add underneath the catá.

## Interpretation and samples

Count four pulses on **1, 7, 13, 19** in each 24-cell 12/8 measure.
In measure 22, compare the short quinto attack on cell 17 at **0:48.12**
with the ringing tone on 21 at **0:48.50**. In measure 119, around **3:58**,
the quinto moves from an open on 15 to a slap on 16. The conga answers on 22.

The opening wood figure anchors the timing. I checked the attack and decay
around 375–400 Hz and the stereo position of the high transients. Many sharp
sounds coincide with strong low drum attacks, so the quinto part is more
conservative here. I scored 724 opens (`O`) and 45 slaps (`S`). The timing
and assignments under the voices are estimates from the mixed recording.

The division between catá, guataca and chekeré is an interpretation of the
mixed recording. A quieter high layer doubles the opening rhythm. The
guataca models its ring at ghost level and moves to soft for selected late
accents. The chekeré represents the broad noisy attacks. I couldn't isolate
a distinct clave line. All sounds are individual percussion samples.

The `shalogun` pack uses mono, level-adjusted WAVs. Multipliers below give
the playback-rate changes baked into the samples. SG denotes
`CubanPercussion_SG/One Shots` with the `_SG_5` suffix omitted. TCP denotes
`TRADITIONAL_CUBAN_PERCUSSION/TCP_DRUM_HITS` with the `TCP_` prefix omitted.

| Track | Source samples |
|---|---|
| CAT · Catá | SG `LOpenCata`, `ROpenCata`, `FlamCata` (×1.06) |
| GUA · Guataca | TCP `Makuta_Guataca_1`, `_3` (×1.23) |
| QTO · Quinto | TCP `Columbia_Quinto_1`, `_2` |
| CON · Conga | TCP `Columbia_Conga_1` and `_4`, SG `SlapCenterConga` |
| TUM · Tumbadora | SG `ToneUpOpenTumba`, `BassTumba` (×1.08), `ToneUpMuffTumba` |
| CHE · Chekeré | Existing `columbin` pack, TCP `Columbia_Shekere_1` |

The offline snapshot contains the individual samples. Check redistribution
permissions before publishing the pack.
