import {OverlayContainer} from '@angular/cdk/overlay';
import {TestBed} from '@angular/core/testing';
import {DocumentSourcePathComponent} from './document-source-path.component';
import {DocumentRulesEditor} from './document-mapping-rules';
import {DocumentMappingDetail} from './mapping.model';

describe('DocumentSourcePathComponent', () => {
    const fields = [{path: ['customer'], types: ['DOCUMENT']}, {path: ['customer', 'name'], types: ['VARCHAR']},
        {path: ['customer', 'city'], types: ['VARCHAR', 'NULL']}, {path: ['items'], types: ['ARRAY']},
        {path: ['literal.dot'], types: ['VARCHAR']}];

    function setup() {
        const editor = new DocumentRulesEditor();
        editor.reset({availableRules: [{type: 'DOCUMENT_COPY_FIELD', label: 'Copy', supportedTargetTypes: [],
            supportedDefaultTypes: ['STRING', 'NUMBER', 'BOOLEAN', 'NULL'], supportedConstantTypes: []}],
            documentRules: {mode: 'ENTIRE_DOCUMENT', fields: []}} as unknown as DocumentMappingDetail);
        editor.add();
        const fixture = TestBed.createComponent(DocumentSourcePathComponent);
        fixture.componentRef.setInput('control', editor.fields.at(0).controls.sourcePath);
        fixture.componentRef.setInput('fields', fields);
        fixture.componentRef.setInput('label', 'Source path');
        fixture.detectChanges();
        const overlay = TestBed.inject(OverlayContainer).getContainerElement();
        return {fixture, editor, overlay, input: fixture.nativeElement.querySelector('input') as HTMLInputElement};
    }

    beforeEach(() => TestBed.configureTestingModule({imports: [DocumentSourcePathComponent], teardown: {destroyAfterEach: true}}));

    it('keeps invalid fields red without a tooltip when no error message is supplied', () => {
        const {fixture, input} = setup();
        expect(input.placeholder).toBe('Field path');
        fixture.componentRef.setInput('invalid', true);
        fixture.detectChanges();
        input.dispatchEvent(new Event('mouseenter'));
        input.focus();
        fixture.detectChanges();
        expect(input.classList.contains('is-invalid')).toBeTrue();
        expect(input.getAttribute('aria-invalid')).toBe('true');
        expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
        fixture.componentRef.setInput('fields', []);
        fixture.detectChanges();
        expect(input.placeholder).toBe('Field path');
        expect(input.classList.contains('is-invalid')).toBeTrue();
        expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    });

    it('keeps names and mixed types on one line with full type hints and without NULL', async () => {
        const {fixture, overlay, input} = setup();
        const types = ['BIGINT', 'BOOLEAN', 'DOUBLE', 'NULL', 'VARCHAR'];
        fixture.componentRef.setInput('fields', [{path: ['name'], types}, {path: ['optional'], types: ['NULL']}]);
        fixture.detectChanges();
        input.click();
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        const button = overlay.querySelector<HTMLButtonElement>('.select-node');
        const name = button.querySelector('span');
        const hint = button.querySelector('small');
        expect(name.textContent).toBe('name');
        expect(hint.textContent).toBe('BIGINT, BOOLEAN, DOUBLE, VARCHAR');
        expect(hint.title).toBe('BIGINT, BOOLEAN, DOUBLE, VARCHAR');
        expect(overlay.textContent).not.toContain('NULL');
        expect(types).toContain('NULL');
        expect(overlay.querySelectorAll('.select-node').length).toBe(2);
        expect(getComputedStyle(name).whiteSpace).toBe('nowrap');
        expect(getComputedStyle(hint).textOverflow).toBe('ellipsis');
        expect(hint.scrollWidth).toBeGreaterThan(hint.clientWidth);
        expect(Math.abs(name.getBoundingClientRect().top - hint.getBoundingClientRect().top)).toBeLessThan(3);
        expect(button.getBoundingClientRect().height).toBeLessThan(45);
        expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(overlay.querySelector('.path-popup').getBoundingClientRect().right);
    });

    it('browses whole subtrees and prevents selecting unsupported literal dotted keys', () => {
        const {fixture, editor, overlay, input} = setup();
        input.click();
        fixture.detectChanges();
        expect(overlay.querySelectorAll('[role="treeitem"]').length).toBe(3);
        const customer = overlay.querySelector<HTMLButtonElement>('.select-node');
        customer.click();
        fixture.detectChanges();
        expect(editor.fields.at(0).controls.sourcePath.value).toBe('customer');
        expect(editor.fields.at(0).controls.targetPath.value).toBe('customer');
        editor.fields.at(0).controls.targetPath.setValue('buyer');
        input.click();
        fixture.detectChanges();
        const literal = Array.from(overlay.querySelectorAll<HTMLButtonElement>('.select-node')).find(button => button.textContent.includes('literal.dot'));
        literal.click();
        fixture.detectChanges();
        expect(literal.disabled).toBeTrue();
        expect(editor.fields.at(0).controls.sourcePath.value).toBe('customer');
        expect(editor.fields.at(0).controls.targetPath.value).toBe('buyer');
    });

    it('expands branches, supports keyboard selection and copies arrays as whole values', async () => {
        const {fixture, editor, overlay, input} = setup();
        const key = async (value: string) => {
            input.dispatchEvent(new KeyboardEvent('keydown', {key: value, bubbles: true}));
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
        };
        await key('ArrowDown');
        expect(input.getAttribute('aria-activedescendant')).toBe(overlay.querySelector('[role="treeitem"]').id);
        await key('ArrowRight');
        expect(overlay.querySelectorAll('[role="treeitem"]').length).toBe(5);
        await key('ArrowDown');
        await key('Enter');
        expect(editor.fields.at(0).controls.sourcePath.value).toBe('customer.city');
        input.click();
        fixture.detectChanges();
        Array.from(overlay.querySelectorAll<HTMLButtonElement>('.select-node')).find(button => button.textContent.includes('items')).click();
        fixture.detectChanges();
        expect(editor.fields.at(0).controls.sourcePath.value).toBe('items');
        expect(editor.fields.at(0).controls.targetPath.value).toBe('items');
    });

    it('uses sidebar tree expanders and restores expansion after filtering and reopening', async () => {
        const {fixture, editor, overlay, input} = setup();
        input.click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(overlay.querySelector('tree-root')).not.toBeNull();
        overlay.querySelector<HTMLElement>('tree-node-expander .toggle-children-wrapper').click();
        fixture.detectChanges();
        expect(overlay.querySelectorAll('[role="treeitem"]').length).toBe(5);
        input.value = 'CUSTOMER.CI';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(overlay.querySelectorAll('[role="treeitem"]').length).toBe(2);
        expect(overlay.textContent).toContain('city');
        expect(overlay.textContent).not.toContain('name');
        input.value = '';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(overlay.querySelectorAll('[role="treeitem"]').length).toBe(5);
        Array.from(overlay.querySelectorAll<HTMLButtonElement>('.select-node')).find(button => button.textContent.includes('city')).click();
        fixture.detectChanges();
        expect(editor.fields.at(0).controls.sourcePath.value).toBe('customer.city');
        input.click();
        fixture.detectChanges();
        expect(overlay.querySelectorAll('[role="treeitem"]').length).toBe(5);
    });

    it('shows array element types and selects nested fields with explicit traversal', async () => {
        const {fixture, editor, overlay, input} = setup();
        fixture.componentRef.setInput('fields', [
            {path: ['addresses'], types: ['ARRAY']},
            {path: ['addresses', '*'], types: ['DOCUMENT', 'VARCHAR']},
            {path: ['addresses', '*', 'city'], types: ['VARCHAR']},
            {path: ['addresses', '*', 'number'], types: ['INTEGER', 'VARCHAR']}
        ]);
        fixture.detectChanges();
        input.value = 'addresses[].city';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const buttons = Array.from(overlay.querySelectorAll<HTMLButtonElement>('.select-node'));
        expect(buttons.find(button => button.querySelector('span').textContent === '[]').querySelector('small').textContent).toBe('DOCUMENT, VARCHAR');
        const city = buttons.find(button => button.querySelector('span').textContent === 'city');
        expect(city.title).toBe('addresses[].city');
        expect(city.querySelector('small').textContent).toBe('VARCHAR');
        city.click();
        fixture.detectChanges();
        expect(editor.fields.at(0).controls.sourcePath.value).toBe('addresses[].city');
        expect(editor.fields.at(0).controls.targetPath.value).toBe('addresses[].city');
    });

    it('allows identity fields and their descendants while keeping invalid paths disabled', () => {
        const {fixture, editor, overlay, input} = setup();
        fixture.componentRef.setInput('fields', [{path: ['_id'], types: ['DOCUMENT']}, {path: ['_id', 'key'], types: ['VARCHAR']},
            {path: ['0'], types: ['VARCHAR']}]);
        fixture.detectChanges();
        input.click();
        fixture.detectChanges();
        let buttons = Array.from(overlay.querySelectorAll<HTMLButtonElement>('.select-node'));
        expect(buttons.find(button => button.textContent.includes('0')).disabled).toBeTrue();
        const entireIdentity = buttons.find(button => button.textContent.includes('_id'));
        expect(entireIdentity.disabled).toBeFalse();
        entireIdentity.click();
        expect(editor.fields.at(0).controls.sourcePath.value).toBe('_id');
        expect(editor.fields.at(0).controls.targetPath.value).toBe('_id');
        expect(editor.form.valid).toBeTrue();
        fixture.detectChanges();
        input.click();
        fixture.detectChanges();
        overlay.querySelector<HTMLElement>('tree-node-expander .toggle-children-wrapper').click();
        fixture.detectChanges();
        buttons = Array.from(overlay.querySelectorAll<HTMLButtonElement>('.select-node'));
        expect(buttons.find(button => button.textContent.includes('key')).disabled).toBeFalse();
        buttons.find(button => button.textContent.includes('key')).click();
        expect(editor.fields.at(0).controls.sourcePath.value).toBe('_id.key');
        expect(editor.form.valid).toBeTrue();
    });

    it('filters sampled fields while retaining manual paths absent from the sample', () => {
        const {fixture, editor, overlay, input} = setup();
        input.value = 'city';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(overlay.querySelectorAll('[role="treeitem"]').length).toBe(2);
        expect(overlay.textContent).toContain('city');
        input.value = 'not.in.sample';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(overlay.textContent).toContain('No sampled fields match');
        input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
        fixture.detectChanges();
        expect(editor.fields.at(0).controls.sourcePath.value).toBe('not.in.sample');
        expect(editor.fields.at(0).controls.targetPath.value).toBe('not.in.sample');
        expect(input.getAttribute('aria-expanded')).toBe('false');
    });

    it('refreshes an open tree when schema discovery replaces the sampled fields', async () => {
        const {fixture, editor, overlay, input} = setup();
        input.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true}));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(input.getAttribute('aria-activedescendant')).not.toBeNull();
        fixture.componentRef.setInput('fields', [{path: ['replacement'], types: ['ARRAY']}]);
        fixture.detectChanges();
        expect(input.getAttribute('aria-activedescendant')).toBeNull();
        expect(overlay.querySelectorAll('[role="treeitem"]').length).toBe(1);
        expect(overlay.textContent).not.toContain('customer');
        overlay.querySelector<HTMLButtonElement>('.select-node').click();
        expect(editor.fields.at(0).controls.sourcePath.value).toBe('replacement');
    });

    it('keeps a plain manual input with no popup until fields have been discovered', () => {
        const {fixture, editor, overlay, input} = setup();
        fixture.componentRef.setInput('fields', []);
        fixture.detectChanges();
        input.click();
        input.value = 'manual.path';
        input.dispatchEvent(new Event('input'));
        const down = new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true, cancelable: true});
        input.dispatchEvent(down);
        fixture.detectChanges();
        expect(overlay.querySelector('.path-popup')).toBeNull();
        expect(fixture.nativeElement.querySelector('.browse-fields')).toBeNull();
        expect(input.getAttribute('role')).toBeNull();
        expect(down.defaultPrevented).toBeFalse();
        expect(editor.fields.at(0).controls.sourcePath.value).toBe('manual.path');
        expect(editor.fields.at(0).controls.targetPath.value).toBe('manual.path');

        fixture.componentRef.setInput('fields', fields);
        fixture.detectChanges();
        input.click();
        fixture.detectChanges();
        expect(overlay.querySelectorAll('[role="treeitem"]').length).toBe(3);
        expect(input.getAttribute('role')).toBe('combobox');
    });

    it('positions the popup beside its input outside a clipped container and allows real pointer selection', async () => {
        const {fixture, editor, overlay, input} = setup();
        Object.assign((fixture.nativeElement as HTMLElement).style, {
            position: 'fixed', left: '120px', top: '120px', width: '240px', height: '48px', overflow: 'hidden'
        });
        input.click();
        fixture.detectChanges();
        await fixture.whenStable();
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        expect(getComputedStyle(overlay).position).toBe('fixed');
        const pane = overlay.querySelector<HTMLElement>('.cdk-overlay-pane');
        expect(getComputedStyle(pane).pointerEvents).toBe('auto');
        const popup = overlay.querySelector<HTMLElement>('.path-popup');
        const origin = input.getBoundingClientRect();
        const bounds = popup.getBoundingClientRect();
        expect(Math.abs(bounds.left - origin.left)).toBeLessThan(2);
        expect(Math.abs(bounds.top - origin.bottom)).toBeLessThan(2);
        expect(bounds.bottom).toBeGreaterThan((fixture.nativeElement as HTMLElement).getBoundingClientRect().bottom);
        const button = popup.querySelector<HTMLButtonElement>('.select-node');
        const target = button.getBoundingClientRect();
        const hit = document.elementFromPoint(target.left + target.width / 2, target.top + target.height / 2) as HTMLElement;
        expect(button.contains(hit)).withContext(`Hit ${hit?.outerHTML}; target ${JSON.stringify(target.toJSON())}`).toBeTrue();
        hit.click();
        fixture.detectChanges();
        expect(editor.fields.at(0).controls.sourcePath.value).toBe('customer');
        expect(editor.fields.at(0).controls.targetPath.value).toBe('customer');
        expect(overlay.querySelector('.path-popup')).toBeNull();
    });
});
