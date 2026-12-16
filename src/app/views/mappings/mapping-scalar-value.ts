import {MappingScalarValue} from './mapping.model';

export type MappingScalarType = 'STRING' | 'NUMBER' | 'BOOLEAN' | 'NULL';

export function mappingScalarType(value: MappingScalarValue | undefined): MappingScalarType | null {
    return value === undefined ? null : value === null ? 'NULL' : typeof value === 'number' ? 'NUMBER'
        : typeof value === 'boolean' ? 'BOOLEAN' : 'STRING';
}

export function parseMappingScalar(value: string | null, type: MappingScalarType | 'ERROR' | null): MappingScalarValue | undefined {
    if (type === null || type === 'ERROR') { return undefined; }
    if (type === 'NULL') { return null; }
    if (value === null || value === '') { return undefined; }
    if (type === 'STRING') { return value; }
    try {
        const parsed = JSON.parse(value);
        return type === 'NUMBER' ? typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : undefined
            : type === 'BOOLEAN' && typeof parsed === 'boolean' ? parsed : undefined;
    } catch {
        return undefined;
    }
}
