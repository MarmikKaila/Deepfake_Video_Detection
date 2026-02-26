"""
Icon Generator Script for DeepFake Detector Chrome Extension.

This script generates simple placeholder PNG icons for the Chrome extension.
Run this script to create the required icon files.

Requirements:
    pip install Pillow

Usage:
    python generate_icons.py
"""

from PIL import Image, ImageDraw, ImageFont
import os

def create_icon(size: int, output_path: str) -> None:
    """
    Create a simple icon with the given size.
    
    Args:
        size: Icon dimensions (width and height)
        output_path: Path to save the PNG file
    """
    # Create image with dark background
    img = Image.new('RGBA', (size, size), (26, 26, 46, 255))  # #1a1a2e
    draw = ImageDraw.Draw(img)
    
    # Draw a circle in the center
    padding = size // 8
    circle_bbox = [padding, padding, size - padding, size - padding]
    
    # Outer ring (accent color)
    draw.ellipse(circle_bbox, outline=(233, 69, 96, 255), width=max(2, size // 16))  # #e94560
    
    # Inner gradient effect (simplified as concentric circles)
    inner_padding = size // 4
    inner_bbox = [inner_padding, inner_padding, size - inner_padding, size - inner_padding]
    draw.ellipse(inner_bbox, fill=(233, 69, 96, 180))  # Semi-transparent accent
    
    # Add "DF" text in center for larger icons
    if size >= 48:
        try:
            # Try to use a system font
            font_size = size // 3
            try:
                font = ImageFont.truetype("arial.ttf", font_size)
            except:
                try:
                    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", font_size)
                except:
                    font = ImageFont.load_default()
            
            text = "DF"
            bbox = draw.textbbox((0, 0), text, font=font)
            text_width = bbox[2] - bbox[0]
            text_height = bbox[3] - bbox[1]
            
            x = (size - text_width) // 2
            y = (size - text_height) // 2 - (size // 16)
            
            draw.text((x, y), text, fill=(255, 255, 255, 255), font=font)
        except Exception as e:
            print(f"Could not add text: {e}")
    
    # Add a small "eye" design for deepfake detection theme
    eye_y = size // 2
    eye_width = size // 3
    eye_height = size // 6
    
    # Draw stylized eye shape
    eye_bbox = [
        size // 2 - eye_width // 2,
        eye_y - eye_height // 2,
        size // 2 + eye_width // 2,
        eye_y + eye_height // 2
    ]
    
    # Save the image
    img.save(output_path, 'PNG')
    print(f"Created: {output_path} ({size}x{size})")


def main():
    """Generate all required icon sizes."""
    # Ensure icons directory exists
    icons_dir = os.path.dirname(os.path.abspath(__file__))
    icons_subdir = os.path.join(icons_dir, 'icons')
    os.makedirs(icons_subdir, exist_ok=True)
    
    # Required icon sizes for Chrome extension
    sizes = [16, 48, 128]
    
    for size in sizes:
        output_path = os.path.join(icons_subdir, f'icon{size}.png')
        create_icon(size, output_path)
    
    print("\nAll icons generated successfully!")
    print("Icons are located in:", icons_subdir)


if __name__ == '__main__':
    main()
