import {DataModel} from './ui-request.model';
import {PolyType} from '../components/data-view/models/result-set.model';
import {AdapterModel, AdapterType, PartitionType, PlacementType} from '../views/adapters/adapter.model';

export enum CatalogState {
    INIT,
    LOADING,
    UP_TO_DATE
}

export class IdEntity {
    id: number;
    name: string;


    constructor(id: number, name: string) {
        this.id = id;
        this.name = name;
    }
}

// tslint:disable-next-line:no-empty-interface
export class NamespaceModel extends IdEntity {
    dataModel: DataModel;
    caseSensitive: boolean;
}

export class EntityModel extends IdEntity {
    namespaceId: number;
    dataModel: DataModel;
    entityType: EntityType;
    modifiable: boolean;
    synchronizedSourceEntityId?: number;
}

// tslint:disable-next-line:no-empty-interface
export interface TableModel extends EntityModel {
    primaryKey: number;
}

// tslint:disable-next-line:no-empty-interface
export interface CollectionModel extends EntityModel {

}

// tslint:disable-next-line:no-empty-interface
export interface GraphModel extends EntityModel {

}

// tslint:disable-next-line:no-empty-interface
export interface FieldModel extends IdEntity {
    entityId: number;
}

export type IdentityMode = 'ALWAYS' | 'BY_DEFAULT';

export interface IdentityColumnOptions {
    mode: IdentityMode;
    start?: string;
    increment?: string;
    min?: string;
    max?: string;
    cycle: boolean;
}

export interface IdentitySequenceState {
    identity?: IdentityColumnOptions;
    nextValue?: string;
}

export function isSignedIdentityInteger(value: string): boolean {
    const text = value?.trim() ?? '';
    if (!/^[+-]?\d+$/.test(text)) {
        return false;
    }
    const limit = text.startsWith('-') ? '9223372036854775808' : '9223372036854775807';
    const digits = text.replace(/^[+-]?0*/, '');
    return digits.length < limit.length || digits.length === limit.length && digits <= limit;
}

export interface ColumnModel extends FieldModel {
    type: PolyType;
    collectionsType: PolyType;
    elementsNullable?: boolean;
    nullable: boolean;
    position: number;
    unique: boolean;
    precision: number;
    scale: number;
    defaultValue: string;
    identity?: IdentityColumnOptions;
    dimension: number;
    cardinality: number;
}

export interface LogicalSnapshotModel {
    id: number;
    supportsIdentityColumns?: boolean;
    namespaces: NamespaceModel[];
    entities: EntityModel[];
    fields: FieldModel[];
    keys: KeyModel[];
    constraints: ConstraintModel[];
    placements: AllocationPlacementModel[];
    partitions: AllocationPartitionModel[];
    allocations: AllocationEntityModel[];
    allocColumns: AllocationColumnModel[];
    adapters: AdapterModel[];
    adapterTemplates: AdapterTemplateModel[];
}


export interface KeyModel extends IdEntity {
    entityId: number;
    namespaceId: number;
    columnIds: number[];
    isPrimary: boolean;
}

export interface ForeignKeyModel extends KeyModel {
    referencedIds: number[];
    referencedEntityId: number;
}

export interface ConstraintModel extends IdEntity {
    keyId: number;
    type: ConstraintType;
}

export interface AllocationEntityModel extends IdEntity {
    logicalEntityId: number;
    placementId: number;
    partitionId: number;
}

export interface AllocationPlacementModel extends IdEntity {
    logicalEntityId: number;
    adapterId: number;
    partitionType: PartitionType;
}

export interface AllocationPartitionModel extends IdEntity {
    logicalEntityId: number;
}

export interface AllocationColumnModel extends IdEntity {
    namespaceId: number;
    placementId: number;
    logicalTableId: number;
    placementType: PlacementType;
    position: number;
    adapterId: number;
}

export interface AdapterTemplateModel {
    adapterName: string;
    adapterType: AdapterType;
    settings: AdapterSettingModel[];
    description: string;
    modes: DeployMode[];
    presets: AdapterPresetModel[];
    persistent: boolean;
}

export interface AdapterPresetModel {
    name: string;
    description: string;
    mode: DeployMode;
    settings: Record<string, string>;
}

export enum DeployMode {
    EMBEDDED = 'EMBEDDED',
    DOCKER = 'DOCKER',
    REMOTE = 'REMOTE',
    ALL = 'ALL'
}

export interface AdapterSettingModel {
    type: string;
    subOf: string;
    name: string;
    nameAlias: string;
    alias: Map<string, string>;
    description: string;
    defaultValue: string;
    canBeNull: boolean;
    required: boolean;
    modifiable: boolean;
    options: string[];
    fileNames: string[];
    dynamic: boolean;
    position: number;
    appliesTo: DeployMode[];
}

export enum EntityType {
    ENTITY = 'ENTITY',
    SOURCE = 'SOURCE',
    VIEW = 'VIEW',
    MATERIALIZED_VIEW = 'MATERIALIZED_VIEW'
}

export enum ConstraintType {
    UNIQUE = 'UNIQUE',
    PRIMARY = 'PRIMARY',
    FOREIGN = 'FOREIGN'
}

//// UTIL

export interface AssetsModel {
    RELATIONAL_ICON: string;
    DOCUMENT_ICON: string;
    GRAPH_ICON: string;
    TABLE_ICON: string;
    COLLECTION_ICON: string;
    VIEW_ICON: string;
    SOURCE_ICON: string;
}


//// REQUESTS
export class NamespaceRequest {

    dataModels: DataModel[] = null;

    constructor(dataModels: DataModel[] = null) {
        this.dataModels = dataModels;
    }
}
