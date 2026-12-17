export interface EntityConfig {
    create: boolean;
    update: boolean;
    delete: boolean;
    sort: boolean;
    search: boolean;
    exploring: boolean;
    hideCreateView?: boolean;
    cardRelWidth?: boolean;
    staticResult?: boolean;
}
