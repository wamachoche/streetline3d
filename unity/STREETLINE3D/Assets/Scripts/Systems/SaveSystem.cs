using System;
using System.IO;
using UnityEngine;

namespace Streetline
{
    [Serializable]
    public class SaveData
    {
        public int credits;
        public int xp;
        public int bestScore;
        public int tricks;
        public int totalCoins;
        public int runs;
        public int bestTimeLeft;
        public int trickMasterDone;
        public int survivalDone;
        public string deck = "grip";
        public string hoodie = "charcoal";
        public bool tutorialSeen;

        public int Level => Mathf.FloorToInt(Mathf.Max(0, xp) / 500f) + 1;
    }

    /// <summary>Small local JSON save under persistentDataPath.</summary>
    public static class SaveSystem
    {
        private static string FilePath => Path.Combine(Application.persistentDataPath, "streetline3d.save.json");

        public static SaveData Load()
        {
            try
            {
                if (!File.Exists(FilePath)) return new SaveData();
                string json = File.ReadAllText(FilePath);
                SaveData data = JsonUtility.FromJson<SaveData>(json);
                if (data == null) return new SaveData();
                data.credits = Mathf.Max(0, data.credits);
                data.xp = Mathf.Max(0, data.xp);
                return data;
            }
            catch (Exception e)
            {
                Debug.LogWarning("STREETLINE save load failed, starting fresh: " + e.Message);
                return new SaveData();
            }
        }

        public static void Save(SaveData data)
        {
            try
            {
                string tmp = FilePath + ".tmp";
                File.WriteAllText(tmp, JsonUtility.ToJson(data, true));
                if (File.Exists(FilePath)) File.Delete(FilePath);
                File.Move(tmp, FilePath);
            }
            catch (Exception e)
            {
                Debug.LogWarning("STREETLINE save failed: " + e.Message);
            }
        }

        public static void Delete()
        {
            try { if (File.Exists(FilePath)) File.Delete(FilePath); } catch { }
        }
    }
}
