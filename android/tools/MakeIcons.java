import java.awt.*;
import java.awt.geom.*;
import java.awt.image.BufferedImage;
import java.io.File;
import javax.imageio.ImageIO;
public class MakeIcons {
  public static void main(String[] a) throws Exception {
    String[][] sizes = {{"48","mdpi"},{"72","hdpi"},{"96","xhdpi"},{"144","xxhdpi"},{"192","xxxhdpi"}};
    for (String[] s : sizes) {
      int n = Integer.parseInt(s[0]);
      BufferedImage img = new BufferedImage(n, n, BufferedImage.TYPE_INT_ARGB);
      Graphics2D g = img.createGraphics();
      g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
      double k = n / 64.0;
      g.scale(k, k);
      g.setColor(new Color(0x0a0d12));
      g.fill(new RoundRectangle2D.Double(0, 0, 64, 64, 12, 12));
      Path2D lime = new Path2D.Double();
      lime.moveTo(18,14); lime.lineTo(44,14); lime.lineTo(36,50); lime.lineTo(10,50); lime.closePath();
      g.setColor(new Color(0xd8ff3e)); g.fill(lime);
      Path2D orange = new Path2D.Double();
      orange.moveTo(30,14); orange.lineTo(50,14); orange.lineTo(42,50); orange.lineTo(26,50); orange.closePath();
      g.setColor(new Color(0xff6a3d)); g.fill(orange);
      g.dispose();
      File dir = new File(a[0], "mipmap-" + s[1]);
      dir.mkdirs();
      ImageIO.write(img, "png", new File(dir, "ic_launcher.png"));
    }
    System.out.println("icons ok");
  }
}
