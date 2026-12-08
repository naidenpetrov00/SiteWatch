export type ComparisonMethod = 'Manual' | 'CheapestCompleteList' | 'LowestPricePerMaterial';

export const comparisonMethods: readonly { value: ComparisonMethod; label: string }[] = [
  { value: 'Manual', label: 'Manual' },
  { value: 'CheapestCompleteList', label: 'Cheapest Complete List' },
  { value: 'LowestPricePerMaterial', label: 'Lowest Price per Material' }
];
