using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Threading;

// Gra.exe - starts the Vite dev server for this folder and opens the default
// browser at the machine's LAN address (http://192.168.x.x:5173), not localhost.
// Build: csc.exe -nologo -target:exe -out:Gra.exe launcher\Program.cs
internal static class Program
{
    private const int Port = 5173;
    private static string root;

    [STAThread]
    private static int Main(string[] args)
    {
        try { Console.Title = "GRA - serwer lokalny"; }
        catch { }

        root = AppDomain.CurrentDomain.BaseDirectory;
        Directory.SetCurrentDirectory(root);

        bool checkOnly = args.Length > 0 &&
            (args[0] == "--check" || args[0] == "/check");

        if (checkOnly)
        {
            Console.WriteLine("Folder: " + root);
            Console.WriteLine("Adres LAN: " + LanAddress());
            Console.WriteLine("Port " + Port + (IsPortOpen() ? " zajety" : " wolny"));
            return 0;
        }

        Console.WriteLine("==============================================");
        Console.WriteLine(" GRA - DOMINIK");
        Console.WriteLine("==============================================");
        Console.WriteLine();

        string node = FindNode();
        if (node == null)
        {
            Console.WriteLine("Nie znaleziono Node.js.");
            Console.WriteLine("Zainstaluj Node.js 22 LTS lub nowszy: https://nodejs.org");
            Pause();
            return 1;
        }

        if (!Directory.Exists(Path.Combine(root, "node_modules")))
        {
            Console.WriteLine("Pierwsze uruchomienie - instaluje zaleznosci (npm ci)...");
            Console.WriteLine("To moze potrwac kilka minut i wymaga internetu.");
            Console.WriteLine();
            int code = RunWait("cmd.exe", "/c npm ci");
            if (code != 0)
            {
                Console.WriteLine();
                Console.WriteLine("Instalacja zaleznosci nie powiodla sie (kod " + code + ").");
                Pause();
                return 1;
            }
            Console.WriteLine();
        }

        string address = LanAddress();

        if (IsPortOpen())
        {
            if (LooksLikeGame())
            {
                Console.WriteLine("Serwer gry juz dziala.");
                Console.WriteLine("Otwieram: " + address);
                OpenBrowser(address);
                Console.WriteLine();
                Console.WriteLine("Zamknij to okno dopiero po zakonczeniu gry.");
                Pause();
                return 0;
            }

            Console.WriteLine("Port " + Port + " jest zajety przez inny program.");
            Console.WriteLine("Zamknij go (np. inne okno serwera gry) i uruchom ten plik ponownie.");
            Pause();
            return 1;
        }

        Console.WriteLine("Uruchamiam serwer gry...");
        Console.WriteLine();

        Process server = StartServer(node);
        if (server == null)
        {
            Pause();
            return 1;
        }

        Console.WriteLine();
        Console.WriteLine("Czekam, az serwer zacznie odpowiadac...");

        bool ready = false;
        DateTime deadline = DateTime.Now.AddSeconds(120);
        while (DateTime.Now < deadline)
        {
            if (server.HasExited) break;
            if (IsPortOpen())
            {
                ready = true;
                break;
            }
            Thread.Sleep(400);
        }

        if (!ready)
        {
            Console.WriteLine();
            Console.WriteLine("Serwer nie wystartowal. Komunikaty bledow sa powyzej.");
            try { if (!server.HasExited) server.Kill(); }
            catch { }
            Pause();
            return 1;
        }

        Console.WriteLine();
        Console.WriteLine("==============================================");
        Console.WriteLine(" Gra dziala pod adresem:");
        Console.WriteLine("   " + address);
        Console.WriteLine("   haslo: Nym");
        Console.WriteLine("==============================================");
        Console.WriteLine();
        Console.WriteLine("Przegladarka otwiera sie automatycznie.");
        Console.WriteLine("To okno zostaw otwarte - jego zamkniecie zatrzyma serwer gry.");
        Console.WriteLine();

        OpenBrowser(address);

        server.WaitForExit();
        Console.WriteLine();
        Console.WriteLine("Serwer zostal zatrzymany.");
        Pause();
        return 0;
    }

    private static string LanAddress()
    {
        string ip = GetLanIp();
        if (ip == null) ip = "127.0.0.1";
        return "http://" + ip + ":" + Port + "/";
    }

    private static string GetLanIp()
    {
        string fallback = null;
        try
        {
            foreach (NetworkInterface ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                string ip = LanIpOf(ni);
                if (ip == null) continue;

                NetworkInterfaceType type = ni.NetworkInterfaceType;
                if (type == NetworkInterfaceType.Ethernet ||
                    type == NetworkInterfaceType.Wireless80211 ||
                    type == NetworkInterfaceType.GigabitEthernet)
                {
                    return ip;
                }
                if (fallback == null) fallback = ip;
            }
        }
        catch { }
        return fallback;
    }

    private static string LanIpOf(NetworkInterface ni)
    {
        if (ni.OperationalStatus != OperationalStatus.Up) return null;
        if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) return null;

        IPInterfaceProperties props;
        try { props = ni.GetIPProperties(); }
        catch { return null; }

        bool hasGateway = false;
        try
        {
            foreach (GatewayIPAddressInformation gw in props.GatewayAddresses)
            {
                if (gw.Address != null && !gw.Address.Equals(IPAddress.Any))
                {
                    hasGateway = true;
                    break;
                }
            }
        }
        catch { }
        if (!hasGateway) return null;

        foreach (UnicastIPAddressInformation addr in props.UnicastAddresses)
        {
            if (addr.Address.AddressFamily != AddressFamily.InterNetwork) continue;
            string ip = addr.Address.ToString();
            if (ip.StartsWith("127.")) continue;
            if (ip.StartsWith("169.254.")) continue;
            return ip;
        }
        return null;
    }

    private static string FindNode()
    {
        try
        {
            ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", "/c where node");
            psi.UseShellExecute = false;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.CreateNoWindow = true;

            using (Process p = Process.Start(psi))
            {
                string output = p.StandardOutput.ReadToEnd();
                p.WaitForExit(5000);
                if (p.ExitCode != 0) return null;

                foreach (string line in output.Split(new char[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
                {
                    string path = line.Trim();
                    if (path.Length > 0 && File.Exists(path)) return path;
                }
            }
        }
        catch { }
        return null;
    }

    private static int RunWait(string file, string arguments)
    {
        ProcessStartInfo psi = new ProcessStartInfo(file, arguments);
        psi.UseShellExecute = false;
        psi.WorkingDirectory = root;

        using (Process p = Process.Start(psi))
        {
            p.WaitForExit();
            return p.ExitCode;
        }
    }

    private static Process StartServer(string node)
    {
        string vite = Path.Combine(root, "node_modules", "vite", "bin", "vite.js");
        if (!File.Exists(vite))
        {
            Console.WriteLine("Brak pliku " + vite + " - uruchom npm ci.");
            return null;
        }

        ProcessStartInfo psi = new ProcessStartInfo(node, "\"" + vite + "\" --host 0.0.0.0");
        psi.UseShellExecute = false;
        psi.WorkingDirectory = root;
        psi.CreateNoWindow = false;
        return Process.Start(psi);
    }

    private static bool IsPortOpen()
    {
        try
        {
            using (TcpClient client = new TcpClient())
            {
                IAsyncResult ar = client.BeginConnect(IPAddress.Loopback, Port, null, null);
                if (!ar.AsyncWaitHandle.WaitOne(500)) return false;
                client.EndConnect(ar);
                return true;
            }
        }
        catch { return false; }
    }

    private static bool LooksLikeGame()
    {
        try
        {
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + Port + "/");
            request.Timeout = 3000;
            request.ReadWriteTimeout = 3000;

            using (WebResponse response = request.GetResponse())
            using (StreamReader reader = new StreamReader(response.GetResponseStream()))
            {
                return reader.ReadToEnd().IndexOf("World Builder", StringComparison.OrdinalIgnoreCase) >= 0;
            }
        }
        catch { return false; }
    }

    private static void OpenBrowser(string url)
    {
        try
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }
        catch
        {
            try { Process.Start("cmd.exe", "/c start \"\" \"" + url + "\""); }
            catch { }
        }
    }

    private static void Pause()
    {
        Console.WriteLine();
        Console.WriteLine("Nacisnij Enter, aby zamknac to okno...");
        try { Console.ReadLine(); }
        catch { }
    }
}
