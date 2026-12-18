// The characters' pictures: six atlases cut from the show's sheets (to add a racer, see
// docs/mighty-kart/NOTES.md).
import { LinearFilter, SRGBColorSpace, TextureLoader } from 'three'
import type { Texture } from 'three'
import { CHAR_ART } from '../art/chars'
import type { CharArt, SpriteFrame } from '../art/types'
import type { CharId } from '../types'

export type ArtSet = Record<CharId, CharArt>

/** Every character's art for the menus and the HUD (no WebGL needed). */
export function charArt(): ArtSet {
  return CHAR_ART
}

/** How many times loadArtTextures calls `onPart`: once for each atlas it fetches. */
export const ART_PARTS = Object.keys(CHAR_ART).length

/** The atlases as textures, for the drivers in the karts. */
export async function loadArtTextures(onPart?: () => void): Promise<Record<CharId, Texture>> {
  const art = charArt()
  const loader = new TextureLoader()
  const out = {} as Record<CharId, Texture>
  await Promise.all(
    (Object.keys(CHAR_ART) as CharId[]).map(async (id) => {
      const t = await loader.loadAsync(art[id].url)
      onPart?.()
      t.colorSpace = SRGBColorSpace
      t.magFilter = LinearFilter
      t.anisotropy = 4
      // The atlases are black under their clear pixels: premultiplied, a filtered edge stays clean.
      t.premultiplyAlpha = true
      t.needsUpdate = true
      out[id] = t
    }),
  )
  return out
}

/** CSS for showing one frame of an atlas in a box `size` px tall (the menus and the HUD). */
export function frameStyle(art: CharArt, f: SpriteFrame, size: number): { width: string; height: string; backgroundImage: string; backgroundSize: string; backgroundPosition: string; backgroundRepeat: string } {
  const k = size / f.h
  return {
    width: `${Math.round(f.w * k)}px`,
    height: `${size}px`,
    backgroundImage: `url(${art.url})`,
    backgroundSize: `${art.width * k}px ${art.height * k}px`,
    backgroundPosition: `${-f.x * k}px ${-f.y * k}px`,
    backgroundRepeat: 'no-repeat',
  }
}
