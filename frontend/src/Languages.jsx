
import { useEffect, useState } from "react";
import API from "./api";

function Languages() {

    const [languages, setLanguages] = useState([]);

    useEffect(() => {
        API.get("/languages")
            .then((response) => {
                setLanguages(response.data.languages);
            })
            .catch((error) => {
                console.log("Error:", error);
            });
    }, []);

    return (
        <div>
            <h2>Supported Languages</h2>

            {languages.map((language, index) => (
                <p key={index}>{language}</p>
            ))}
        </div>
    );
}

export default Languages;
