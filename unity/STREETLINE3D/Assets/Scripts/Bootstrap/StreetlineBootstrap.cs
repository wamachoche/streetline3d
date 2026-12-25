using UnityEngine;

namespace Streetline
{
    /// <summary>
    /// Starts STREETLINE 3D in any scene after load. Create an empty scene and
    /// press Play: this spawns the game root (camera, plaza, skater, UI).
    /// If you add SkateGame to a scene manually, this bootstrap does nothing.
    /// </summary>
    public static class StreetlineBootstrap
    {
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void Boot()
        {
            if (Object.FindFirstObjectByType<SkateGame>() != null) return;
            var root = new GameObject("STREETLINE 3D");
            Object.DontDestroyOnLoad(root);
            root.AddComponent<SkateGame>();
        }
    }
}
