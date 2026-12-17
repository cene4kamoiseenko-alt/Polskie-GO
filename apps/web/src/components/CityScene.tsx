import type { ReactNode } from 'react';
import { markets, scenery } from '../lib/winter';
import { Snow } from './Snow';
import { Beaver } from './Beaver';
import harbour from '../assets/cities/gdansk@640.webp';
import square from '../assets/cities/krakow@640.webp';
import evening from '../assets/home/evening.webp';

const sceneryArt = { harbour, square, evening };

/** Use a clean city panorama so only the player's equipped character is on stage. */
export function CityScene({ scene, children, className = '' }: {
  scene: keyof typeof sceneryArt;
  children: ReactNode;
  className?: string;
}) {
  const winter = scenery() !== 'normal';
  const src = winter ? markets[scene === 'square' ? 'day' : 'night'] : sceneryArt[scene];
  return (
    <div className={`city-scene is-${scene} ${className}`}>
      <img data-quest-art={scene === 'harbour' ? 'hero' : scene === 'square' ? 'life' : undefined} className="city-backdrop" alt="" src={src} decoding="async" draggable={false} />
      {winter && <Snow />}
      <div className="scene-copy">{children}</div>
      <div data-hero-avatar className="scene-actor" aria-hidden>
        <Beaver mood="wave" size={224} />
      </div>
    </div>
  );
}
