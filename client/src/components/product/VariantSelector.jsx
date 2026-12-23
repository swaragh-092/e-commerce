import React, { useMemo, useState } from 'react';
import { getImageText, getMediaUrl } from '../../utils/media';
import {
    Box,
    Typography,
    Button,
    Chip,
    FormControl,
    InputLabel,
    MenuItem,
    Radio,
    RadioGroup,
    Select,
    Tooltip,
    FormControlLabel,
} from '@mui/material';
import {
    getVariantAttributeGroups,
    getVariantOptionEntries,
} from '../../utils/variantOptions';
import {
    formatAttributeValue,
    getAttributeValueA11yLabel,
    getSwatchColor,
    resolveAttributePresentation,
} from '../../utils/attributePresentation';

const compactOption = {
    minWidth: 40,
    maxWidth: '100%',
    minHeight: { xs: 40, md: 34 },
    height: 'auto',
    px: { xs: 1, sm: 1.25 },
    py: 0.5,
    fontSize: '0.875rem',
    lineHeight: 1.4,
    fontWeight: 600,
    borderRadius: '6px',
    color: 'text.primary',
    border: '1px solid',
    borderColor: 'divider',
    bgcolor: 'background.paper',
    '&[aria-pressed="true"]': {
        bgcolor: 'action.selected',
        borderColor: 'primary.main',
        boxShadow: (theme) => `inset 0 0 0 1px ${theme.palette.primary.main}`,
    },
    '&:hover': { borderColor: 'primary.main', bgcolor: 'action.hover' },
};

const isVariantAvailable = (variant) => {
    const stock = Number(variant?.stockQty || 0);
    const reserved = Number(variant?.reservedQty || 0);
    return variant?.isActive !== false && (variant?.unlimitedStock || (stock - reserved) > 0);
};

const VariantSelector = ({ variants, selectedVariantId, onSelect, compact = false }) => {
    const activeVariants = useMemo(
        () => (Array.isArray(variants) ? variants.filter((variant) => variant?.isActive !== false) : []),
        [variants]
    );
    const [previewId, setPreviewId] = useState(null);
    const groups = useMemo(() => getVariantAttributeGroups(activeVariants), [activeVariants]);
    const choices = useMemo(() => activeVariants.map((variant) => ({
        variant,
        values: Object.fromEntries(getVariantOptionEntries(variant).map(({ attributeId, valueId }) => [attributeId, valueId])),
    })), [activeVariants]);
    const selections = choices.find(({ variant }) => variant.id === (selectedVariantId ?? previewId))?.values || {};

    if (!activeVariants.length) return null;

    // Filter by earlier choices only. A colour available in XL must still be
    // reachable when the current colour is only sold in S.
    const matches = new Map();
    let candidates = choices.filter(({ variant }) => isVariantAvailable(variant))
        .map(({ variant, values }) => ({
            variant, values,
            score: groups.filter(({ attributeId: id }) => values[id] === selections[id]).length,
        }));
    for (const { attributeId } of groups) {
        const options = new Map();
        for (const { variant, values, score } of candidates) {
            const value = values[attributeId];
            if (!options.has(value) || options.get(value).score < score) options.set(value, { variant, score });
        }
        matches.set(attributeId, options);
        if (selections[attributeId]) {
            candidates = candidates.filter(({ values }) => values[attributeId] === selections[attributeId]);
        }
    }
    const swatchSize = compact ? { xs: 40, md: 36 } : 54;
    const hasMatchingVariant = (group, valueId) => matches.get(group.attributeId).has(valueId);
    const handleSelect = (attributeId, valueId) => {
        const choice = matches.get(attributeId)?.get(valueId);
        if (!choice) return;
        if (selectedVariantId == null) setPreviewId(choice.variant.id);
        onSelect(choice.variant);
    };

    const unselectedGroups = groups.filter((group) => !selections[group.attributeId]);
    const allGroupsSelected = unselectedGroups.length === 0;
    const renderOption = (group, value) => {
        const isSelected = selections[group.attributeId] === value.valueId;
        const isAvailable = hasMatchingVariant(group, value.valueId);
        const label = formatAttributeValue(value, group.attribute);
        const swatchColor = getSwatchColor(value);
        const { displayType } = resolveAttributePresentation(group);
        const commonA11y = getAttributeValueA11yLabel(group, value, isSelected, !isAvailable);

        if (displayType === 'swatch' || displayType === 'image') {
            const imageUrl = displayType === 'image' ? value.imageUrl : null;
            const hasVisual = Boolean(imageUrl || swatchColor);
            const content = (
                <Button
                    key={value.valueId}
                    disabled={!isAvailable}
                    onClick={() => handleSelect(group.attributeId, value.valueId)}
                    aria-label={commonA11y}
                    aria-pressed={isSelected}
                    sx={{
                        width: hasVisual ? swatchSize : 'auto',
                        minWidth: compact ? 0 : 54,
                        height: swatchSize,
                        p: 0.5,
                        borderRadius: hasVisual ? '50%' : 1.5,
                        border: '2px solid',
                        borderColor: isSelected ? 'primary.main' : 'divider',
                        bgcolor: 'background.paper',
                        boxShadow: isSelected && !compact ? '0 0 0 3px rgba(108, 99, 255, 0.18)' : 'none',
                        ...(compact && !hasVisual && compactOption),
                        opacity: isAvailable ? 1 : 0.38,
                        '&:hover': {
                            borderColor: isAvailable ? 'primary.main' : 'divider',
                            bgcolor: 'background.paper',
                        },
                    }}
                >
                    {hasVisual ? <Box
                        component={imageUrl ? 'img' : 'span'}
                        {...(imageUrl && { src: getMediaUrl(imageUrl), ...getImageText(value.imageMedia, label) })}
                        sx={{
                            width: compact ? '100%' : 40,
                            height: compact ? '100%' : 40,
                            borderRadius: '50%',
                            border: '1px solid',
                            borderColor: swatchColor === '#ffffff' ? 'divider' : 'transparent',
                            bgcolor: imageUrl ? 'transparent' : swatchColor,
                            objectFit: 'cover',
                        }}
                    /> : <Box component="span" sx={{ px: 1 }}>{label}</Box>}
                </Button>
            );

            return (
                <Tooltip key={value.valueId} title={(imageUrl && value.imageMedia?.title) || label || value.valueLabel} arrow>
                    <span>{content}</span>
                </Tooltip>
            );
        }

        if (displayType === 'chip') {
            return (
                <Chip
                    key={value.valueId}
                    label={label}
                    clickable
                    color={isSelected ? 'primary' : 'default'}
                    variant={isSelected ? 'filled' : 'outlined'}
                    onClick={isAvailable ? () => handleSelect(group.attributeId, value.valueId) : undefined}
                    disabled={!isAvailable}
                    aria-label={commonA11y}
                    aria-pressed={isSelected}
                    sx={{
                        ...(compact ? {
                            ...compactOption,
                            '& .MuiChip-label': { whiteSpace: 'normal', px: 0 },
                        } : { height: 38, px: 0.5, fontWeight: 700 }),
                        opacity: isAvailable ? 1 : 0.42,
                        cursor: isAvailable ? 'pointer' : 'not-allowed',
                    }}
                />
            );
        }

        return (
            <Button
                key={value.valueId}
                variant={displayType === 'text' ? 'text' : (isSelected ? 'contained' : 'outlined')}
                disabled={!isAvailable}
                onClick={() => handleSelect(group.attributeId, value.valueId)}
                aria-label={commonA11y}
                aria-pressed={isSelected}
                sx={{
                    ...(compact ? compactOption : {
                        minWidth: 64, height: 42, px: 1.75, borderRadius: 1.5, fontWeight: 800,
                    }),
                    textDecoration: displayType === 'text' && isSelected ? 'underline' : 'none',
                    textTransform: 'none',
                }}
            >
                {label}
            </Button>
        );
    };

    return (
        <Box sx={compact ? { display: 'grid', gap: 1.25, overflowWrap: 'anywhere' } : { my: 3 }}>
            {groups.map((group) => {
                const { displayType, valueType } = resolveAttributePresentation(group);
                const selectedLabel = group.values.find((value) => value.valueId === selections[group.attributeId]);

                return (
                <Box key={group.attributeId} sx={compact ? {
                    display: 'grid',
                    gridTemplateColumns: 'min(28%, 108px) minmax(0, 1fr)',
                    alignItems: 'center',
                    gap: 1,
                    minWidth: 0,
                } : { mb: 2.75 }}>
                    <Typography variant="subtitle2" id={compact ? `variant-${group.attributeId}-label` : undefined} sx={{
                        mb: compact ? 0 : 1, fontWeight: 'bold',
                        ...(compact && { fontSize: '0.875rem', lineHeight: 1.4, '&::first-letter': { textTransform: 'uppercase' } }),
                    }}>
                        {group.attributeName}
                        {!compact && selections[group.attributeId] && (
                            <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 1, fontWeight: 'normal' }}>
                                - {selectedLabel ? formatAttributeValue(selectedLabel, group.attribute) : ''}
                            </Typography>
                        )}
                    </Typography>
                    {displayType === 'dropdown' ? (
                        <FormControl size="small" sx={compact ? { width: '100%', maxWidth: 260 } : { minWidth: { xs: '100%', sm: 260 } }}>
                            {!compact && <InputLabel id={`variant-${group.attributeId}-label`}>{group.attributeName}</InputLabel>}
                            <Select
                                labelId={`variant-${group.attributeId}-label`}
                                label={compact ? undefined : group.attributeName}
                                value={selections[group.attributeId] || ''}
                                onChange={(event) => handleSelect(group.attributeId, event.target.value)}
                            >
                                {group.values.map((value) => {
                                    const label = formatAttributeValue(value, group.attribute);
                                    return (
                                        <MenuItem
                                            key={value.valueId}
                                            value={value.valueId}
                                            disabled={!hasMatchingVariant(group, value.valueId)}
                                        >
                                            {label}
                                        </MenuItem>
                                    );
                                })}
                            </Select>
                        </FormControl>
                    ) : displayType === 'radio' ? (
                        <RadioGroup
                            row
                            aria-label={group.attributeName}
                            value={selections[group.attributeId] || ''}
                            onChange={(event) => handleSelect(group.attributeId, event.target.value)}
                            sx={{ gap: 1 }}
                        >
                            {group.values.map((value) => {
                                const label = formatAttributeValue(value, group.attribute);
                                const isAvailable = hasMatchingVariant(group, value.valueId);
                                return (
                                    <FormControlLabel
                                        key={value.valueId}
                                        value={value.valueId}
                                        disabled={!isAvailable}
                                        control={<Radio size="small" />}
                                        label={label}
                                        sx={{
                                            px: 1,
                                            border: '1px solid',
                                            borderColor: selections[group.attributeId] === value.valueId ? 'primary.main' : 'divider',
                                            borderRadius: 1.5,
                                            mr: 0,
                                            ...(compact && { ml: 0, pl: 0, maxWidth: '100%', '& .MuiFormControlLabel-label': { fontSize: '0.875rem' } }),
                                        }}
                                    />
                                );
                            })}
                        </RadioGroup>
                    ) : (
                        <Box
                            role="radiogroup"
                            aria-label={group.attributeName}
                            sx={{
                                display: 'flex',
                                gap: compact ? { xs: 0.75, sm: 1 } : (displayType === 'swatch' || displayType === 'image' ? 1.25 : 1),
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                ...(compact && { '& > span': { display: 'inline-flex', maxWidth: '100%' } }),
                            }}
                        >
                            {group.values.map((value) => renderOption({ ...group, presentationType: displayType, valueType }, value))}
                        </Box>
                    )}
                </Box>
                );
            })}

            {groups.length > 1 && !allGroupsSelected && (
                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mt: 1, gridColumn: '1 / -1' }}>
                    <Typography variant="caption" color="warning.main">
                        Please also select:
                    </Typography>
                    {unselectedGroups.map((group) => (
                        <Chip key={group.attributeId} label={group.attributeName} size="small" variant="outlined" color="warning" />
                    ))}
                </Box>
            )}
        </Box>
    );
};

export default VariantSelector;
