# Portico design direction

- **Product.** USDC from Base opens a never-used Stellar address. The person receiving it signs once.
- **User.** Sender: pays someone abroad, comes now and then. Recipient: arrives from a link, probably on a phone, has never heard of a trustline.
- **Character.** Welcoming, solid, sunlit.
- **World.** A portico: the covered entrance of a building, held up by columns. A parcel can wait there safely until somebody comes to the door.
- **Signature.** The lamp over the door. Lit means the address exists on Stellar. Used the same way everywhere.
- **Time of day is state.** The sky behind the portico is the claim window: morning when money arrives, dusk as the deadline gets closer, night when it can go back. Never decorative.

## Structure (the owner's house pattern: Fleet, Racket, Spacefill)
Sticky header with an object that travels along its edge as you scroll (here: the sun, crossing and setting into a moon). Huge headline left, one working SVG machine right. A moving band under the hero (here: a carved frieze). Numbered sections, alternating full-colour grounds. Interactive comparison. Proof with real transactions and an honest "still to prove" line. Terminal block. Separate app page. Press-down buttons with hard shadows, thick ink outlines, word-by-word headline reveal.
Same skeleton, new building: no fuel station, no yellow ground, no Instrument Serif.

## Tokens
| Token | Value | Use |
|---|---|---|
| sky | #9CCBF3 | hero ground, daytime |
| dusk | #F3A683 | waiting |
| night | #18234A | refund section, text on it is marble |
| marble | #F5F3EC | page, columns |
| stone | #DDD9CC | quiet surfaces, shading on columns |
| ink | #111A33 | text, outlines, shadows |
| muted | #46506B | secondary text |
| terra | #E8532B | roof, door, primary action (ink text on it) |
| terra-text | #A93413 | terracotta as text on marble |
| lamp | #FFD45E | only the lamp and what it lights |
| usdc | #2456D6 | the parcel and USDC amounts |

Type: **Marcellus** (letterforms from Roman inscriptions) for headlines, **Figtree** for the interface, **IBM Plex Mono** for addresses, hashes and labels. Self-hosted, OFL. Body 17px. Nothing below 13px. Tabular figures.

## The machine
A pediment on three columns, steps, a door and a lamp. The columns are what a Stellar address needs: **Account**, **USDC line**, **Money**. "Plain transfer": the parcel arrives, there are no columns, it bounces back. "Portico": the first column rises out of the parcel, the lamp lights, the parcel rests on the step; the recipient's signature raises the second; the money goes in and the third stands. An amount control shows the live quote: what is sent, what the setup takes, what they receive.
The same component shows the real state of a real payment on the payment page.

## Copy
Plain words. "Opens their account", not "creates a trustline" (the term appears once, in the technical details). No long dashes. Never say delivered before the chain does. Errors say what happened, where the money is and what to do.
Headline: **They've never used Stellar. *Pay them anyway.***
