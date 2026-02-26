"""Script to fix notebook cell for Keras 3 compatibility."""
import json

notebook_path = r'd:\deepfake video detection extension\deepfake-detector\notebook\main.ipynb'

with open(notebook_path, 'r', encoding='utf-8') as f:
    nb = json.load(f)

# Find and fix the cell with save_format='tf'
for cell in nb['cells']:
    if cell['cell_type'] == 'code':
        source = cell['source']
        source_text = ''.join(source)
        
        if "save_format='tf'" in source_text:
            # Find and replace the problematic section
            new_source_text = source_text.replace(
                "# Save in SavedModel format\n"
                "print(f\"\\n💾 Saving model in SavedModel format...\")\n"
                "print(f\"   Path: {SAVED_MODEL_PATH}\")\n"
                "model.save(SAVED_MODEL_PATH, save_format='tf')\n"
                "print(f\"   ✅ SavedModel saved\")",
                
                "# Save in SavedModel format (Keras 3 compatible)\n"
                "print(f\"\\n💾 Saving model in SavedModel format...\")\n"
                "print(f\"   Path: {SAVED_MODEL_PATH}\")\n"
                "try:\n"
                "    # Keras 3 uses export() method\n"
                "    model.export(SAVED_MODEL_PATH)\n"
                "    print(f\"   ✅ SavedModel saved\")\n"
                "except AttributeError:\n"
                "    # Fallback for older Keras\n"
                "    tf.saved_model.save(model, SAVED_MODEL_PATH)\n"
                "    print(f\"   ✅ SavedModel saved (tf.saved_model)\")"
            )
            
            # Convert back to list format
            cell['source'] = [line + '\n' for line in new_source_text.split('\n')[:-1]] + [new_source_text.split('\n')[-1]]
            print("Cell fixed successfully!")
            break

with open(notebook_path, 'w', encoding='utf-8') as f:
    json.dump(nb, f, ensure_ascii=False, indent=1)

print("Notebook saved!")
