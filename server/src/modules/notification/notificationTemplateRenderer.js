'use strict';

const handlebars = require('handlebars');
const AppError = require('../../utils/AppError');

const { if: ifBlock, unless, each, with: withBlock } = handlebars.helpers;
const blockHelpers = { if: ifBlock, unless, each, with: withBlock };
const literalTypes = new Set(['StringLiteral', 'NumberLiteral', 'BooleanLiteral', 'UndefinedLiteral', 'NullLiteral']);
const blockedKeys = new Set(['constructor', 'prototype', '__proto__']);

const invalidTemplate = () => new AppError('VALIDATION_ERROR', 400, 'Use template variables and if, unless, each, or with blocks.');
const renderLimitExceeded = () => new AppError('VALIDATION_ERROR', 400, 'The rendered notification is too large.');

const ownValue = (value, key) => value == null || blockedKeys.has(key)
    ? undefined
    : Object.getOwnPropertyDescriptor(value, key)?.value;

function prepareExpression(node) {
    if (literalTypes.has(node.type)) return () => node.value;
    if (node.type !== 'PathExpression' || node.parts.some(key => blockedKeys.has(key))) throw invalidTemplate();

    return ({ contexts, data }) => {
        let value = node.data ? data : contexts[node.depth];
        if (node.data) {
            for (let depth = 0; depth < node.depth; depth += 1) value = ownValue(value, '_parent');
        }
        return node.parts.reduce(ownValue, value);
    };
}

function prepareProgram(program, depth = 0) {
    if (!program) return () => '';
    if (depth > 32 || program.blockParams?.length) throw invalidTemplate();

    const statements = program.body.map((node) => {
        if (node.type === 'ContentStatement') return scope => appendText(scope, node.value);
        if (node.type === 'CommentStatement') return () => '';

        if (node.type === 'MustacheStatement' && node.escaped && !node.params.length && !node.hash) {
            const read = prepareExpression(node.path);
            return (scope) => {
                const value = read(scope);
                if (!['string', 'number', 'boolean'].includes(typeof value)) return '';
                const text = String(value);
                return appendText(scope, scope.escape ? handlebars.escapeExpression(text) : text);
            };
        }

        if (node.type === 'BlockStatement' && Object.hasOwn(blockHelpers, node.path.original) && node.params.length === 1) {
            const helper = blockHelpers[node.path.original];
            const read = prepareExpression(node.params[0]);
            const body = prepareProgram(node.program, depth + 1);
            const inverse = prepareProgram(node.inverse, depth + 1);
            const pairs = node.hash?.pairs || [];
            if (pairs.some(({ key, value }) => (helper !== ifBlock && helper !== unless)
                || key !== 'includeZero' || value.type !== 'BooleanLiteral')) throw invalidTemplate();
            const hash = Object.fromEntries(pairs.map(({ key, value }) => [key, value.value]));

            return (scope) => {
                const context = scope.contexts[0];
                const value = read(scope);
                const nestedScope = (next, options) => ({
                    ...scope,
                    contexts: next === context ? scope.contexts : [next, ...scope.contexts],
                    data: options?.data || scope.data,
                });
                return helper.call(context, typeof value === 'function' ? undefined : value, {
                    name: node.path.original,
                    hash,
                    data: scope.data,
                    fn: (next, options) => body(nestedScope(next, options)),
                    inverse: (next, options) => inverse(nestedScope(next, options)),
                });
            };
        }

        throw invalidTemplate();
    });

    return scope => statements.map(statement => {
        if (--scope.budget.remaining < 0) throw renderLimitExceeded();
        return statement(scope);
    }).join('');
}

function appendText(scope, text) {
    scope.budget.characters -= text.length;
    if (scope.budget.characters < 0) throw renderLimitExceeded();
    return text;
}

function prepareNotificationTemplate(source) {
    if (typeof source !== 'string' || source.length > 150000) throw invalidTemplate();
    try {
        return prepareProgram(handlebars.parse(source));
    } catch {
        throw invalidTemplate();
    }
}

function renderNotificationTemplate(source, variables, escape = true) {
    return prepareNotificationTemplate(source)({
        contexts: [variables], data: { root: variables }, escape, budget: { remaining: 100000, characters: 2000000 },
    });
}

module.exports = { prepareNotificationTemplate, renderNotificationTemplate };
