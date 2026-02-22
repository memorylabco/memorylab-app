import os
import re

def process_file(filepath):
    with open(filepath, 'r', encoding='utf-8') as f:
        content = f.read()

    # Regex to find `import { ... } from '@mui/icons-material';`
    # It handles multi-line imports
    pattern = r"import\s+\{([^}]+)\}\s+from\s+['\"]@mui/icons-material['\"];"
    
    matches = re.finditer(pattern, content)
    
    new_content = content
    modified = False
    
    # Process from the end so replacements don't mess up indices
    for match in reversed(list(matches)):
        start, end = match.span()
        import_block = match.group(0)
        imports_text = match.group(1)
        
        # Parse the imports
        # split by comma, remove whitespace
        items = [i.strip() for i in imports_text.split(',')]
        
        replacement_lines = []
        for item in items:
            if not item: continue
            
            # Handle 'X as Y'
            if ' as ' in item:
                original, alias = item.split(' as ')
                original = original.strip()
                alias = alias.strip()
                replacement_lines.append(f"import {alias} from '@mui/icons-material/{original}';")
            else:
                replacement_lines.append(f"import {item} from '@mui/icons-material/{item}';")
                
        replacement = '\n'.join(replacement_lines)
        
        # Replace in new_content
        new_content = new_content[:start] + replacement + new_content[end:]
        modified = True
        
    if modified:
        with open(filepath, 'w', encoding='utf-8') as f:
            f.write(new_content)
        print(f"Refactored: {filepath}")

def scan_directory(directory):
    for root, dirs, files in os.walk(directory):
        for file in files:
            if file.endswith('.js') or file.endswith('.jsx') or file.endswith('.ts') or file.endswith('.tsx'):
                process_file(os.path.join(root, file))

if __name__ == "__main__":
    scan_directory('/home/jgao/dev/mono/ux/shared')
