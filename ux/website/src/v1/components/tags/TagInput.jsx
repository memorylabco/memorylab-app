import React, { useState } from 'react';
import {
  Autocomplete,
  TextField,
  Chip,
  Popover,
  Typography
} from '@mui/material';

const TagInput = ({
  selectedTags = [],
  onTagsChange,
  availableTags = [],
  placeholder = "Add tags...",
  error = null,
  onClearError
}) => {
  const [inputValue, setInputValue] = useState('');
  const containerRef = React.useRef(null);

  const handleTagsChange = (event, newTags) => {
    const uniqueTagNames = [...new Set(
      newTags.map(tag => (typeof tag === 'string' ? tag.trim() : '')).filter(Boolean)
    )];
    onTagsChange(uniqueTagNames);
  };

  const filterOptions = (options, { inputValue }) => {
    const filtered = options.filter(option =>
      option.toLowerCase().includes(inputValue.toLowerCase())
    );
    if (
      inputValue.trim() &&
      !filtered.some(option => option.toLowerCase() === inputValue.toLowerCase())
    ) {
      filtered.push(inputValue.trim());
    }
    return filtered;
  };

  return (
    <div ref={containerRef} style={{ position: 'relative' }}>
      <Autocomplete
        multiple
        freeSolo
        options={availableTags}
        value={selectedTags}
        onChange={handleTagsChange}
        inputValue={inputValue}
        onInputChange={(event, newInputValue) => {
          setInputValue(newInputValue);
          if (onClearError && error) {
            onClearError();
          }
        }}
        filterOptions={filterOptions}
        getOptionLabel={(option) => option}
        renderTags={(tagValue, getTagProps) =>
          tagValue.map((option, index) => (
            <Chip
              {...getTagProps({ index })}
              key={index}
              label={option}
              size="small"
              sx={{
                fontSize: '12px'
              }}
            />
          ))
        }
        renderInput={(params) => (
          <TextField
            {...params}
            placeholder={selectedTags.length === 0 ? placeholder : ''}
            variant="standard"
            size="small"
            sx={{
              '& .MuiInputBase-root': {
                padding: '4px',
              },
              '& .MuiInputBase-input::placeholder': {
                fontSize: '14px',
              },
              '& .MuiInput-underline:before': {
                borderBottom: error ? '2px solid #EF4444' : 'none',
              },
              '& .MuiInput-underline:after': {
                borderBottom: error ? '2px solid #EF4444' : 'none',
              },
              '& .MuiInput-underline:hover:not(.Mui-disabled):before': {
                borderBottom: error ? '2px solid #EF4444' : 'none',
              },
            }}
          />
        )}
        sx={{
          minWidth: 120,
          '& .MuiAutocomplete-tag': {
            margin: '2px',
          },
          '& .MuiOutlinedInput-root': {
            border: 'none',
            '& fieldset': {
              border: 'none',
            },
            '&:hover fieldset': {
              border: 'none',
            },
            '&.Mui-focused fieldset': {
              border: 'none',
            },
          }
        }}
      />
      {error && (
        <Popover
          open={Boolean(error)}
          anchorEl={containerRef.current}
          onClose={() => {
            if (onClearError) {
              onClearError();
            }
          }}
          anchorOrigin={{
            vertical: 'bottom',
            horizontal: 'left',
          }}
          transformOrigin={{
            vertical: 'top',
            horizontal: 'left',
          }}
          PaperProps={{
            sx: {
              padding: '8px 12px',
              backgroundColor: '#FEF2F2',
              border: '1px solid #FECACA',
              borderRadius: '8px',
              boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)',
              marginTop: '4px'
            }
          }}
        >
          <Typography
            variant="caption"
            sx={{
              color: '#EF4444',
              fontSize: '12px',
              display: 'block'
            }}
          >
            {error}
          </Typography>
        </Popover>
      )}
    </div>
  );
};

export default TagInput;
