import { Packr } from 'msgpackr';

// Preserve Set/Map types in serialized project data.
export const packr = new Packr({ useRecords: true, mapsAsObjects: false, moreTypes: true });
