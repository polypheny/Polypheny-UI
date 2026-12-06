import {CommonModule} from '@angular/common';
import {TestBed} from '@angular/core/testing';
import {NgxJsonViewerModule} from 'ngx-json-viewer';
import {JsonErrorViewerComponent} from './json-error-viewer.component';
import {JsonTextComponent} from '../json-text/json-text.component';
import {CombinedResult} from '../data-view.model';
import {DocumentResult, RelationalResult} from '../models/result-set.model';
import {DataModel} from '../../../models/ui-request.model';

describe('Document field errors in JSON results', () => {
    beforeEach(() => TestBed.configureTestingModule({imports: [CommonModule, NgxJsonViewerModule, JsonErrorViewerComponent], declarations: [JsonTextComponent]}));

    it('keeps successful values and defaults while showing errors only in failed fields', () => {
        const fixture = TestBed.createComponent(JsonTextComponent);
        const document = {name: {$conversionError: 'Cannot convert Alice to BIGINT.'}, status: 'unknown', amount: 'conversion failed', count: 0, active: false, optional: null};
        fixture.componentRef.setInput('text', JSON.stringify(document));
        fixture.detectChanges();
        const view = fixture.nativeElement as HTMLElement;
        expect(view.querySelectorAll('.field-error').length).toBe(1);
        expect(view.querySelector('.field-error').textContent).toContain('name:');
        expect(view.querySelector('.field-error').textContent).toContain('Cannot convert Alice to BIGINT.');
        expect(view.querySelector('summary').textContent).toBe('Conversion error');
        for (const value of ['unknown', 'conversion failed', '0', 'false', 'null']) {
            expect(view.textContent).toContain(value);
        }
        expect(fixture.componentInstance.json()).toEqual(document);
    });

    it('distinguishes nested paths from literal dotted keys and preserves diagnostic paths', () => {
        const fixture = TestBed.createComponent(JsonTextComponent);
        const errors = [{path: ['profile', 'amount'], message: 'Nested conversion failed.'}, {path: ['literal.key'], message: 'Literal key conversion failed.'}];
        fixture.componentRef.setInput('text', JSON.stringify({profile: {amount: {$conversionError: errors[0].message}, active: true},
            'profile.amount': 42, 'literal.key': {$conversionError: errors[1].message}}));
        fixture.componentRef.setInput('expanded', true);
        fixture.detectChanges();
        const view = fixture.nativeElement as HTMLElement;
        expect(view.querySelectorAll('.field-error').length).toBe(2);
        expect(view.textContent).toContain('Nested conversion failed.');
        expect(view.textContent).toContain('Literal key conversion failed.');
        expect(view.textContent).toContain('profile.amount');
        expect(view.textContent).toContain('42');
        expect(view.textContent).toContain('active');
        expect(errors[0].path).toEqual(['profile', 'amount']);
        expect(errors[1].path).toEqual(['literal.key']);
        expect(view.querySelector<HTMLDetailsElement>('.nested-field').open).toBeTrue();
    });

    it('uses the existing viewer without diagnostics and clears errors when a new page is valid', () => {
        const fixture = TestBed.createComponent(JsonTextComponent);
        fixture.componentRef.setInput('text', JSON.stringify({amount: {$conversionError: 'Conversion failed.'}}));
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelectorAll('.field-error').length).toBe(1);
        fixture.componentRef.setInput('text', '{"amount":42,"optional":null}');
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('app-json-error-viewer')).toBeNull();
        expect(fixture.nativeElement.querySelector('ngx-json-viewer')).not.toBeNull();
        expect(fixture.nativeElement.textContent).not.toContain('Conversion failed.');
        expect(fixture.componentInstance.json()).toEqual({amount: 42, optional: null});
    });

    it('leaves strings and ordinary documents containing similar keys unchanged', () => {
        const fixture = TestBed.createComponent(JsonTextComponent);
        const document = {message: 'Conversion failed.', object: {$conversionError: 'ordinary data', other: true}, number: {$conversionError: 42}};
        fixture.componentRef.setInput('text', JSON.stringify(document));
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('app-json-error-viewer')).toBeNull();
        expect(fixture.componentInstance.json()).toEqual(document);
    });

    it('renders field names and conversion messages as text', () => {
        const fixture = TestBed.createComponent(JsonTextComponent);
        const key = '<img src=x>', message = 'Cannot convert <img src=x onerror=alert(1)>.';
        fixture.componentRef.setInput('text', JSON.stringify({[key]: {$conversionError: message}}));
        fixture.detectChanges();
        expect(fixture.nativeElement.textContent).toContain(key);
        expect(fixture.nativeElement.textContent).toContain(message);
        expect(fixture.nativeElement.querySelector('img')).toBeNull();
    });

    it('carries document errors through the result model without affecting relational cell errors', () => {
        const documents = Object.assign(new DocumentResult(), {dataModel: DataModel.DOCUMENT, data: ['{"amount":{"$conversionError":"Conversion failed."}}']});
        const converted = CombinedResult.fromDocument(documents);
        expect(converted.data).toEqual([documents.data]);
        const relational = Object.assign(new RelationalResult(null), {dataModel: DataModel.RELATIONAL, data: [[null]], cellErrors: {0: {0: 'Conversion failed.'}}});
        const result = CombinedResult.fromRelational(relational);
        expect(result.cellErrors).toBe(relational.cellErrors);
    });
});
