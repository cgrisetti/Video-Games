import * as THREE from 'three';
import type { DeckThemeId, TileData, TileFeatureKind } from '../../../../shared/protocol';
import type { CentrepieceKind } from '../../../../shared/tileFeatures';

export interface DeckPropTheme {
  deckId: DeckThemeId;
  primaryColor: number;
  secondaryColor: number;
  accentColor: number;
  emissiveColor: number;
  stoneTint: number;
  woodTint: number;
  foliageTint: number;
  metalTint: number;
}

export interface DeckDioramaBuildContext {
  deckId: DeckThemeId;
  tile: TileData;
  elapsed?: number;
}

export interface DeckDioramaInstance {
  group: THREE.Group;
  update?: (elapsed: number) => void;
}

export interface DeckDioramaFactory {
  readonly deckId: DeckThemeId;
  readonly theme: DeckPropTheme;
  readonly supportedKinds: readonly CentrepieceKind[];
  canBuild(kind: CentrepieceKind): boolean;
  createCentrepiece(
    kind: CentrepieceKind,
    context?: DeckDioramaBuildContext
  ): DeckDioramaInstance | null;
  createFeatureProp?(
    kind: TileFeatureKind,
    context?: DeckDioramaBuildContext
  ): DeckDioramaInstance | null;
}
